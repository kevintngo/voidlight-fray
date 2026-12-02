#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Voidlight 2 - soundtrack for the 30 s gameplay / VFX showcase.

D minor, 120 BPM, 4/4, 15 bars = exactly 30.000 s.  The picture cuts every
two bars (0, 4, 8, 12, 16, 20, 24 s) and bar 15 (28-30 s) is the ring-out.

Every sound is a CC0 sampled instrument from the Versilian libraries
(VSCO-2-CE and VCSL, both CC0 1.0 Universal).  Nothing is synthesised except
mixing tools: envelopes, EQ, the hall impulse response, the bus limiter and a
short sub-sine under the three biggest drum hits.

    python3 tools/music/showcase.py fetch    # download the samples listed below
    python3 tools/music/showcase.py render [stems_dir]   # -> art/music/showcase-30s.wav + SOURCES.md
    python3 tools/music/showcase.py verify [spectrogram.png]
    python3 tools/music/showcase.py prune    # delete sample files the score does not use

Deterministic: fixed seed, no wall-clock or environment dependence.
Python 3.9+, numpy, scipy (Pillow only for the verify spectrogram).
"""
import os
import re
import struct
import subprocess
import sys
import urllib.parse
import wave
from fractions import Fraction

import numpy as np
from scipy import signal
from scipy.ndimage import minimum_filter1d, uniform_filter1d

# --------------------------------------------------------------------------
# Constants
# --------------------------------------------------------------------------
SR = 48000
BPM = 120.0
BEAT = 60.0 / BPM                    # 0.5 s
BARS = 15
TOTAL_S = BARS * 4 * BEAT            # 30.0 s
N_OUT = int(round(TOTAL_S * SR))     # 1,440,000 samples
PRE_S = 0.5                          # render head-room before t=0 (cropped)
TAIL_S = 4.0                         # render tail after 30 s (cropped)
SEED = 20261129
CUTS_S = [0.0, 4.0, 8.0, 12.0, 16.0, 20.0, 24.0, 28.0]

REVERB_DB = -2.0                     # hall return level
RING_DAMP_DB_S = 14.0                # extra decay of the final chord after 28.4 s
TARGET_LUFS = -17.0                  # integrated, BS.1770 K-weighted
CEILING_DB = -1.3                    # limiter ceiling (sample peak)
TRUE_PEAK_DB = -1.0                  # hard requirement, checked 4x oversampled

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
MUSIC_DIR = os.path.join(ROOT, "art", "music")
SAMPLES_DIR = os.path.join(MUSIC_DIR, "samples")
OUT_WAV = os.path.join(MUSIC_DIR, "showcase-30s.wav")
SOURCES_MD = os.path.join(MUSIC_DIR, "SOURCES.md")

VSCO, VCSL = "VSCO-2-CE", "VCSL"
REPOS = {
    VSCO: dict(url="https://github.com/sgossner/VSCO-2-CE",
               commit="440300901dfe9275fd84e0b7763af1f8443ae62e",
               name="Versilian Studios Chamber Orchestra 2: Community Edition",
               licence="CC0 1.0 Universal (LICENSE file at the repository root)"),
    VCSL: dict(url="https://github.com/sgossner/VCSL",
               commit="c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e",
               name="Versilian Community Sample Library",
               licence="CC0 1.0 Universal (LICENSE file at the repository root; "
                       "README: \"This collection is under a Creative Commons 0 license\")"),
}


def raw_url(repo, rel):
    return "https://raw.githubusercontent.com/sgossner/%s/%s/%s" % (
        repo, REPOS[repo]["commit"], urllib.parse.quote(rel))


# --------------------------------------------------------------------------
# Small helpers
# --------------------------------------------------------------------------
_NOTE = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def hz(pitch):
    """'D2', 'Bb1', 'C#4' (scientific pitch, A4 = 440) or a number -> Hz."""
    if isinstance(pitch, (int, float)):
        return float(pitch)
    m = re.fullmatch(r"([A-Ga-g])([#b]?)(-?\d)", pitch)
    if not m:
        raise ValueError("bad pitch %r" % (pitch,))
    semis = _NOTE[m.group(1).upper()] + {"#": 1, "b": -1, "": 0}[m.group(2)]
    midi = 12 * (int(m.group(3)) + 1) + semis
    return 440.0 * 2.0 ** ((midi - 69) / 12.0)


def db(x):
    return 10.0 ** (x / 20.0)


def to_db(x):
    return 20.0 * np.log10(np.maximum(x, 1e-12))


def read_wav(path):
    """Minimal RIFF reader: 16/24/32-bit PCM and float, incl. WAVE_FORMAT_EXTENSIBLE."""
    with open(path, "rb") as f:
        data = f.read()
    if data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        raise ValueError("not a WAV file: %s" % path)
    pos, fmt, pcm = 12, None, None
    while pos + 8 <= len(data):
        cid = data[pos:pos + 4]
        size = struct.unpack("<I", data[pos + 4:pos + 8])[0]
        body = data[pos + 8:pos + 8 + size]
        if cid == b"fmt ":
            tag, ch, sr, _, _, bits = struct.unpack("<HHIIHH", body[:16])
            if tag == 0xFFFE:
                tag = struct.unpack("<H", body[24:26])[0]
            fmt = (tag, ch, sr, bits)
        elif cid == b"data":
            pcm = body
        pos += 8 + size + (size & 1)
    tag, ch, sr, bits = fmt
    if tag == 1 and bits == 16:
        a = np.frombuffer(pcm[:len(pcm) // 2 * 2], "<i2").astype(np.float64) / 32768.0
    elif tag == 1 and bits == 24:
        b = np.frombuffer(pcm[:len(pcm) // 3 * 3], np.uint8).reshape(-1, 3).astype(np.int32)
        v = b[:, 0] | (b[:, 1] << 8) | (b[:, 2] << 16)
        v = np.where(v >= 1 << 23, v - (1 << 24), v)
        a = v.astype(np.float64) / 8388608.0
    elif tag == 1 and bits == 32:
        a = np.frombuffer(pcm[:len(pcm) // 4 * 4], "<i4").astype(np.float64) / 2147483648.0
    elif tag == 3:
        a = np.frombuffer(pcm, "<f4" if bits == 32 else "<f8").astype(np.float64)
    else:
        raise ValueError("unsupported WAV encoding tag=%d bits=%d: %s" % (tag, bits, path))
    a = a[:len(a) // ch * ch].reshape(-1, ch)
    if ch == 1:
        a = np.repeat(a, 2, axis=1)
    return a[:, :2].copy(), sr, bits


def moving_rms(x, win):
    """Centred moving RMS of a mono signal, same length."""
    win = max(1, int(win))
    c = np.concatenate([[0.0], np.cumsum(x * x)])
    n = len(x)
    lo = np.clip(np.arange(n) - win // 2, 0, n)
    hi = np.clip(lo + win, 0, n)
    return np.sqrt((c[hi] - c[lo]) / win)


def first_at_least(env, level):
    idx = np.flatnonzero(env >= level)
    return int(idx[0]) if len(idx) else 0


def biquad(kind, f, gain_db=0.0, q=0.7071):
    """RBJ cookbook biquad as one SOS row."""
    a_ = 10.0 ** (gain_db / 40.0)
    w = 2 * np.pi * f / SR
    cw, sw = np.cos(w), np.sin(w)
    alpha = sw / (2 * q)
    if kind == "hp":
        b = [(1 + cw) / 2, -(1 + cw), (1 + cw) / 2]
        a = [1 + alpha, -2 * cw, 1 - alpha]
    elif kind == "lp":
        b = [(1 - cw) / 2, 1 - cw, (1 - cw) / 2]
        a = [1 + alpha, -2 * cw, 1 - alpha]
    elif kind == "peak":
        b = [1 + alpha * a_, -2 * cw, 1 - alpha * a_]
        a = [1 + alpha / a_, -2 * cw, 1 - alpha / a_]
    elif kind == "hs":
        s = 2 * np.sqrt(a_) * alpha
        b = [a_ * ((a_ + 1) + (a_ - 1) * cw + s), -2 * a_ * ((a_ - 1) + (a_ + 1) * cw),
             a_ * ((a_ + 1) + (a_ - 1) * cw - s)]
        a = [(a_ + 1) - (a_ - 1) * cw + s, 2 * ((a_ - 1) - (a_ + 1) * cw), (a_ + 1) - (a_ - 1) * cw - s]
    elif kind == "ls":
        s = 2 * np.sqrt(a_) * alpha
        b = [a_ * ((a_ + 1) - (a_ - 1) * cw + s), 2 * a_ * ((a_ - 1) - (a_ + 1) * cw),
             a_ * ((a_ + 1) - (a_ - 1) * cw - s)]
        a = [(a_ + 1) + (a_ - 1) * cw + s, -2 * ((a_ - 1) + (a_ + 1) * cw), (a_ + 1) + (a_ - 1) * cw - s]
    else:
        raise ValueError(kind)
    return np.array([b[0] / a[0], b[1] / a[0], b[2] / a[0], 1.0, a[1] / a[0], a[2] / a[0]])


def apply_eq(x, eq):
    if not eq:
        return x
    sos = np.vstack([biquad(*e) for e in eq])
    return signal.sosfilt(sos, x, axis=0)


# --------------------------------------------------------------------------
# Instruments: every sample file used, where it comes from, how it is played
# --------------------------------------------------------------------------
# kind   perc  = struck/plucked: trimmed to the transient, rings naturally
#        short = spiccato strings: aligned on the bow "speak" point, shaped short
#        sus   = bowed sustain / tremolo: held for the note length, then released
#        swell = bowed metal / rubbed glass: slow bloom, held, released
# zones  (repo, path, root pitch as sounding scientific name or Hz, velocity layer)
#        Root pitches were measured from the files (VSCO strings are labelled an
#        octave below scientific pitch; the glock, glasses, gong and timpani are
#        given in measured Hz).  None = unpitched, transposed only by `tune`.
# gain   level of a velocity-1.0 note (dBFS of its loudest 25 ms / held RMS)
# send   reverb send in dB relative to the dry level
INSTRUMENTS = {}


def _zones(repo, folder, template, notes, layers, rrs):
    out = []
    for label, root in notes:
        for li, lname in enumerate(layers):
            for rr in rrs:
                out.append((repo, folder + "/" + template.format(n=label, v=lname, r=rr), root, li))
    return out


INSTRUMENTS["cb_spic"] = dict(
    label="Solo contrabass, spiccato", kind="short", env_ms=14, anchor=0.7, max_lead=0.07,
    gain=-17.0, pan=0.0, width=0.5, send=-17.0, layer_split=[0.62], sigma_ms=4.0,
    eq=[("hp", 34), ("peak", 2500, -6.0, 0.7), ("hs", 6000, -3.0)],
    zones=_zones(VSCO, "Strings/Solo Contrabass/Spic", "BKCtbss_Spic_{n}_{v}_{r}.wav",
                 [("D1", "D2"), ("C1", "C2"), ("A#0", "Bb1")], ["v1", "v3"], ["rr1", "rr2"]))

INSTRUMENTS["cb_sus"] = dict(
    label="Solo contrabass, sustain (non vibrato)", kind="sus", env_ms=30,
    gain=-20.5, pan=0.0, width=0.5, send=-18.0, layer_split=[0.5], attack=0.02, release=0.45,
    eq=[("hp", 34), ("hs", 1200, -6.0)],
    zones=[(VSCO, "Strings/Solo Contrabass/SusNV/BKCtbss_SusNV_D1_v1_rr1.wav", "D2", 0),
           (VSCO, "Strings/Solo Contrabass/SusNV/BKCtbss_SusNV_D1_v3_rr1.wav", "D2", 1),
           (VSCO, "Strings/Solo Contrabass/SusNV/BKCtbss_SusNV_A#0_v3_rr1.wav", "Bb1", 1),
           (VSCO, "Strings/Solo Contrabass/SusNV/BKCtbss_SusNV_C1_v3_rr1.wav", "C2", 1)])

INSTRUMENTS["vc_spic"] = dict(
    label="Cello section, spiccato", kind="short", env_ms=7, anchor=0.55, max_lead=0.05,
    gain=-18.0, pan=0.20, width=0.8, send=-10.0, layer_split=[0.6], sigma_ms=4.0,
    eq=[("hp", 70), ("peak", 2400, -5.0, 0.7), ("hs", 7000, 2.0)],
    zones=_zones(VSCO, "Strings/Cello Section/spic", "spic_{n}_{v}_{r}.wav",
                 [("D2", "D3"), ("F2", "F3"), ("A2", "A3"), ("C3", "C4"), ("E3", "E4")],
                 ["v1", "v2"], ["RR1", "RR2"]))

INSTRUMENTS["vc_sus"] = dict(
    label="Cello section, sustain (vibrato)", kind="sus", env_ms=20,
    gain=-22.0, pan=0.12, width=0.9, send=-9.0, layer_split=[0.5], attack=0.03, release=0.5,
    eq=[("hp", 70), ("peak", 2500, -4.0, 0.7)],
    zones=[(VSCO, "Strings/Cello Section/susvib/susvib_%s_1.wav" % f, r, l) for f, r, l in [
        ("D2_v1", "D3", 0), ("D2_v3", "D3", 1), ("A2_v1", "A3", 0), ("A2_v3", "A3", 1),
        ("F2_v1", "F3", 0), ("F2_v3", "F3", 1)]])

INSTRUMENTS["vc_trem"] = dict(
    label="Cello section, tremolo", kind="sus", env_ms=20,
    gain=-20.5, pan=0.18, width=0.9, send=-8.0, layer_split=[0.5], attack=0.08, release=0.25,
    eq=[("hp", 80), ("peak", 2500, -5.0, 0.7)],
    zones=[(VSCO, "Strings/Cello Section/trem/trem_%s_1.wav" % f, r, l) for f, r, l in [
        ("A2_v1", "A3", 0), ("A2_v2", "A3", 1), ("E3_v1", "E4", 0), ("E3_v2", "E4", 1)]])

INSTRUMENTS["vn_trem"] = dict(
    label="Violin section, tremolo", kind="sus", env_ms=20,
    gain=-25.5, pan=-0.35, width=0.9, send=-6.0, layer_split=[], attack=0.15, release=0.25,
    eq=[("hp", 250), ("peak", 2500, -6.0, 0.7)],
    zones=[(VSCO, "Strings/Violin Section/Trem/VlnEns_Trem_A3_v1.wav", "A4", 0),
           (VSCO, "Strings/Violin Section/Trem/VlnEns_Trem_E4_v1.wav", "E5", 0)])

INSTRUMENTS["timp"] = dict(
    label="Timpani, hits", kind="perc", env_ms=2,
    gain=-16.0, pan=-0.15, width=0.5, send=-12.0, layer_split=[0.7], sigma_ms=2.0,
    release=0.9, max_shift=3.7,
    eq=[("hp", 40), ("peak", 2500, -3.0, 0.7)],
    zones=[(VSCO, "Percussion/Timpani/Timpani1_Hit_v3_rr1_Sum.wav", 90.18, 0),
           (VCSL, "Membranophones/Struck Membranophones/Timpani 1/Hit/Timpani1_Hit_v4_rr1_Sum.wav", 90.18, 1),
           (VCSL, "Membranophones/Struck Membranophones/Timpani 1/Hit/Timpani1_Hit_v4_rr2_Sum.wav", 90.18, 1),
           (VSCO, "Percussion/Timpani/Timpani2_Hit_v3_rr1_Sum.wav", 122.1, 0),
           (VSCO, "Percussion/Timpani/Timpani2_Hit_v3_rr2_Sum.wav", 122.1, 0),
           (VSCO, "Percussion/Timpani/Timpani2_Hit_v4_rr1_Sum.wav", 122.1, 1),
           (VSCO, "Percussion/Timpani/Timpani2_Hit_v4_rr2_Sum.wav", 122.1, 1),
           (VSCO, "Percussion/Timpani/Timpani3_Hit_v3_rr1_Sum.wav", 142.98, 0),
           (VSCO, "Percussion/Timpani/Timpani3_Hit_v3_rr2_Sum.wav", 142.98, 0),
           (VSCO, "Percussion/Timpani/Timpani3_Hit_v4_rr1_Sum.wav", 142.98, 1)])

INSTRUMENTS["bd"] = dict(
    label="Concert bass drum, hits", kind="perc", env_ms=2,
    gain=-14.0, pan=0.0, width=0.3, send=-16.0, layer_split=[0.3, 0.5, 0.7, 0.88], sigma_ms=2.0,
    release=0.8, eq=[("hp", 28), ("hs", 2000, -4.0)],
    zones=[(VSCO, "Percussion/BDrumNewhit_v%d_rr%d_Sum.wav" % (v, r), None, l)
           for l, v in enumerate([2, 4, 5, 6, 7]) for r in (1, 2)])

INSTRUMENTS["bd_big"] = dict(
    label="Orchestral bass drum (VSCO 1), hits", kind="perc", env_ms=2,
    gain=-14.5, pan=0.0, width=0.4, send=-16.0, layer_split=[0.5, 0.8], sigma_ms=0.0,
    release=1.2, tune=0.6, eq=[("hp", 26), ("hs", 1800, -5.0)],
    zones=[(VSCO, "VSCO 1 Percussion/drums/bass/bdrum_%s.wav" % f, None, l)
           for l, f in enumerate(["mp_1", "f_1", "fff_1"])])

INSTRUMENTS["drum_lo"] = dict(
    label="Large frame/ethnic drum, mallet (tuned to D2)", kind="perc", env_ms=2,
    gain=-15.0, pan=-0.12, width=0.5, send=-12.0, layer_split=[0.3, 0.55, 0.8], sigma_ms=3.0,
    release=0.5, tune=1.75, eq=[("hp", 40), ("peak", 2500, -4.0, 0.7)],
    zones=[(VSCO, "VSCO 1 Percussion/drums/other/ethnic/giant/mallet/EthnicLargeMallet_hit_%s.wav" % f, None, l)
           for f, l in [("pp_1", 0), ("mf_1", 1), ("f_1", 2), ("ff_1", 3), ("ff_2", 3)]])

INSTRUMENTS["tom"] = dict(
    label="Low tenor drum / tom (tuned to F2)", kind="perc", env_ms=2,
    gain=-16.0, pan=0.15, width=0.6, send=-11.0, layer_split=[0.35, 0.6, 0.82], sigma_ms=3.0,
    release=0.4, tune=0.5, eq=[("hp", 50), ("peak", 2500, -4.0, 0.7)],
    zones=[(VSCO, "VSCO 1 Percussion/drums/tenor/tenor_lower/tenor_%s.wav" % f, None, l)
           for f, l in [("pp_1", 0), ("mp_1", 0), ("mf_1", 1), ("mf_3", 1),
                        ("f_1", 2), ("f_2", 2), ("ff_1", 3), ("ff_2", 3)]])

INSTRUMENTS["bells"] = dict(
    label="Tubular bells", kind="perc", env_ms=2,
    gain=-18.0, pan=0.18, width=0.7, send=-7.0, layer_split=[0.7], sigma_ms=2.0,
    release=2.5, eq=[("hp", 150), ("peak", 2000, -6.0, 0.6)],
    zones=[(VCSL, "Idiophones/Struck Idiophones/Tubular Bells 2/TB_hit_%s.wav" % f, r, l) for f, r, l in [
        ("D4_v2_1", "D4", 0), ("D4_v4_2", "D4", 1), ("A4_v2_1", "A4", 0), ("A4_v4_1", "A4", 1),
        ("D5_v2_2", "D5", 0), ("F4_v2_2", "F4", 0)]])

INSTRUMENTS["harp"] = dict(
    label="Concert harp", kind="perc", env_ms=2,
    gain=-18.0, pan=-0.38, width=0.6, send=-8.0, layer_split=[], sigma_ms=4.0,
    release=1.2, eq=[("hp", 50), ("peak", 2500, -3.0, 0.7), ("hs", 7000, 3.0)],
    zones=[(VSCO, "Strings/Harp/KSHarp_%s_mf.wav" % n, n, 0) for n in ["D2", "A2", "D4", "F4", "A4"]])

INSTRUMENTS["glock"] = dict(
    label="Glockenspiel, soft mallets", kind="perc", env_ms=2,
    gain=-29.0, pan=-0.20, width=0.8, send=-4.0, layer_split=[], sigma_ms=4.0,
    release=1.5, eq=[("hp", 900), ("hs", 7000, 2.0)],
    zones=[(VCSL, "Idiophones/Struck Idiophones/Glockenspiel/glock_soft_%s.wav" % f, r, 0) for f, r in [
        ("G5_01", 1579.0), ("C6_01", 2112.0), ("G6_01", 3165.0)]])

INSTRUMENTS["vibes"] = dict(
    label="Vibraphone, bowed", kind="swell", env_ms=50,
    gain=-24.0, pan=0.0, width=1.0, send=-5.0, layer_split=[], attack=0.25, release=0.9,
    eq=[("hp", 150), ("peak", 2500, -3.0, 0.7)],
    zones=[(VCSL, "Idiophones/Struck Idiophones/Vibraphone/Bowed/Vibes_bowed_%s_rr1_Main.wav" % f, r, 0)
           for f, r in [("E3", "E4"), ("D4", "D5"), ("A4", "A5"), ("E5", "E6")]])

INSTRUMENTS["glass"] = dict(
    label="Wine glasses, rubbed (slow)", kind="swell", env_ms=50,
    gain=-26.0, pan=0.0, width=1.0, send=-5.0, layer_split=[], attack=0.3, release=0.9,
    eq=[("hp", 300), ("peak", 2400, -4.0, 0.8)],
    zones=[(VCSL, "Idiophones/Friction Idiophones/Wine Glasses/Sustains/Slow/%s" % f, r, 0) for f, r in [
        ("glass2_F#4_Slow_1_Main.wav", 734.9), ("glass3_A#4_Slow_1_Main.wav", 962.5),
        ("glass4_D5_Slow_2_Main.wav", 1178.4)]])

INSTRUMENTS["gong"] = dict(
    label="Gong (tam-tam)", kind="perc", env_ms=4,
    gain=-18.0, pan=0.05, width=0.8, send=-10.0, layer_split=[0.55], sigma_ms=0.0,
    release=2.0, eq=[("hp", 60), ("lp", 1600, 0.0, 0.6), ("lp", 2600, 0.0, 0.7)],
    zones=[(VCSL, "Idiophones/Struck Idiophones/Gong 1/gong_p.wav", 143.5, 0),
           (VCSL, "Idiophones/Struck Idiophones/Gong 1/gong_f.wav", 142.0, 1)])


def all_files():
    seen, out = set(), []
    for name, inst in INSTRUMENTS.items():
        for repo, rel, _root, _layer in inst["zones"]:
            if (repo, rel) not in seen:
                seen.add((repo, rel))
                out.append((name, repo, rel))
    return out


# --------------------------------------------------------------------------
# Sample loading
# --------------------------------------------------------------------------
class Sample(object):
    __slots__ = ("repo", "rel", "root", "layer", "data", "sr", "lead")


_loaded = {}


def load_sample(inst_name, zone):
    repo, rel, root, layer = zone
    key = (inst_name, repo, rel)
    if key in _loaded:
        return _loaded[key]
    inst = INSTRUMENTS[inst_name]
    path = os.path.join(SAMPLES_DIR, repo, rel)
    raw, sr, _bits = read_wav(path)
    mono = raw.mean(axis=1)
    env = moving_rms(mono, sr * inst["env_ms"] / 1000.0)
    kind = inst["kind"]
    # Trim the silent pre-roll and find the point that must land on the grid.
    if kind == "perc":
        m = env[:int(0.4 * sr)].max()
        anchor = first_at_least(env, 0.2 * m)
        start = max(0, anchor - int(0.0015 * sr))
    elif kind == "short":
        m = env[:int(0.5 * sr)].max()
        anchor = first_at_least(env, inst.get("anchor", 0.45) * m)
        start = max(0, first_at_least(env, 0.06 * m) - int(0.003 * sr),
                    anchor - int(inst.get("max_lead", 0.045) * sr))
    elif kind == "sus":
        m = env[:int(1.5 * sr)].max()
        start = max(0, first_at_least(env, 0.04 * m) - int(0.005 * sr))
        anchor = start
    else:  # swell
        m = env.max()
        start = max(0, first_at_least(env, db(-28.0) * m) - int(0.01 * sr))
        anchor = start
    x = raw[start:].copy()
    # Remove the recorded left/right bias, then set the stereo width.
    rl = np.sqrt(np.mean(x[:, 0] ** 2)) + 1e-12
    rr = np.sqrt(np.mean(x[:, 1] ** 2)) + 1e-12
    k = float(np.clip(np.sqrt(rr / rl), db(-5.0), db(5.0)))
    x[:, 0] *= k
    x[:, 1] /= k
    mid = 0.5 * (x[:, 0] + x[:, 1])
    side = 0.5 * (x[:, 0] - x[:, 1]) * inst["width"]
    x = np.stack([mid + side, mid - side], axis=1)
    # Level-normalise so that `gain` means the same thing for every sample.
    power = 0.5 * (x[:, 0] ** 2 + x[:, 1] ** 2)
    if kind in ("perc", "short"):
        ref = moving_rms(np.sqrt(power), 0.025 * sr)[:int(0.6 * sr)].max()
    else:
        ref = np.percentile(moving_rms(np.sqrt(power), 0.1 * sr)[:int(4.0 * sr)], 85)
    x /= max(ref, 1e-9)
    s = Sample()
    s.repo, s.rel, s.layer, s.data, s.sr = repo, rel, layer, x, sr
    s.root = None if root is None else hz(root)
    s.lead = (anchor - start) / float(sr)
    _loaded[key] = s
    return s


_rs_cache = {}


def resample(s, step, n_out):
    """Play sample `s` at `step` source samples per output sample (pitch + rate)."""
    need_src = min(len(s.data), int(n_out * step) + 64)
    cacheable = len(s.data) < 4 * s.sr
    if cacheable:
        need_src = len(s.data)
    key = (s.repo, s.rel, round(step, 7), need_src)
    if key not in _rs_cache:
        fr = Fraction(1.0 / step).limit_denominator(1024)
        out = signal.resample_poly(s.data[:need_src], fr.numerator, fr.denominator, axis=0)
        if not cacheable:
            return out[:n_out]
        _rs_cache[key] = out
    return _rs_cache[key][:n_out]


# --------------------------------------------------------------------------
# Score
# --------------------------------------------------------------------------
class Score(object):
    """Notes are placed in beats (quarter notes at 120 BPM; beat 0 = 0.0 s)."""

    def __init__(self):
        self.events = []

    def note(self, inst, beat, pitch=None, dur=1.0, vel=0.7, **kw):
        """dur in beats.  kw: tight (no humanise), layer, tune, shape, bend, pan, lead, gain."""
        self.events.append(dict(inst=inst, beat=float(beat), pitch=pitch, dur=float(dur),
                                vel=float(vel), **kw))

    def pattern(self, inst, start, pat, pitch, vels, step=0.25, dur=None, **kw):
        """Step sequence. `pat` is a string, one char per step, '.' = rest.
        `vels` maps a char to a velocity; `pitch` is one pitch or {char: pitch}.
        Upper-case steps are accents and are bowed twice as long."""
        for i, ch in enumerate(pat.replace(" ", "").replace("|", "")):
            if ch == ".":
                continue
            p = pitch[ch] if isinstance(pitch, dict) else pitch
            d = dur if dur is not None else step * (2.0 if ch.isupper() and step < 0.5 else 1.0)
            self.note(inst, start + i * step, p, d, vels[ch], **kw)

    def sub(self, beat, level):
        """Mixing tool, not an instrument: short sine an octave under a drum hit."""
        self.events.append(dict(inst="_sub", beat=float(beat), vel=float(level)))


def build_score():
    s = Score()
    T = dict(tight=True)          # cut accents sit exactly on the grid
    ramp = lambda a, b, n: [a + (b - a) * i / max(1, n - 1) for i in range(n)]

    # ---- Scene 1, 0-4 s (bars 1-2): the void-side pier.  D pedal, pulse wakes up.
    s.note("bd_big", 0, vel=0.62, **T)
    s.note("bd", 0, vel=0.80, **T)
    s.note("timp", 0, "D2", dur=3, vel=0.74, **T)
    s.sub(0, 0.55)
    s.note("gong", 0, "D3", dur=5, vel=0.45, **T)
    s.note("bells", 0, "D4", dur=4, vel=0.52, **T)
    s.note("harp", 0, "D2", dur=6, vel=0.75, **T)
    s.note("cb_sus", 0, "D2", dur=8.0, vel=0.62, shape=[(0, 1.0), (0.3, 0.7), (1, 0.75)])
    s.note("vc_sus", 0, "D3", dur=8.0, vel=0.36, layer=0, shape=[(0, 0.6), (0.6, 1.0), (1, 0.9)])
    s.note("vc_sus", 4, "A3", dur=4.0, vel=0.30, layer=0, lead=0.12)
    #                     bar 1            bar 2          (eighths, 3+3+2)
    for i, ch in enumerate("..xXxxXx" + "XxxXxxXx"):
        if ch != ".":
            v = 0.34 + 0.02 * i + (0.14 if ch == "X" else 0.0)
            s.note("cb_spic", i * 0.5, "D2", dur=0.5, vel=v)
    for b, v in [(2, 0.30), (3, 0.26), (4, 0.50), (5.5, 0.40), (7, 0.46)]:
        s.note("drum_lo", b, vel=v)
    s.note("tom", 7.5, vel=0.34)

    # ---- Scene 2, 4-8 s (bars 3-4): the sealed gate.  Bb with a raised 4th
    #      (E against F) in bowed metal, and a glass note that sags flat.
    s.note("bd", 8, vel=0.60, **T)
    s.note("timp", 8, "Bb2", dur=3, vel=0.62, **T)
    s.note("drum_lo", 8, vel=0.50, **T)
    s.note("cb_sus", 8, "Bb1", dur=8.0, vel=0.56, shape=[(0, 1.0), (0.4, 0.75), (1, 0.85)])
    s.note("vc_sus", 8, "F3", dur=7.6, vel=0.30, layer=0, lead=0.10)
    s.note("vibes", 8.0, "E4", dur=7.0, vel=0.62)
    s.note("vibes", 9.0, "A5", dur=6.0, vel=0.50, pan=-0.35)
    s.note("vibes", 10.0, "D5", dur=5.5, vel=0.46, pan=0.35)
    s.note("vibes", 12.0, "E6", dur=3.6, vel=0.34, pan=-0.15)
    s.note("glass", 10.0, "D6", dur=5.8, vel=0.42, bend=(0.0, -55.0), pan=0.25)
    for i, ch in enumerate("XxxXxxXx" + "XxxXxxXx"):
        v = 0.30 + 0.012 * i + (0.12 if ch == "X" else 0.0)
        if i > 0:
            s.note("cb_spic", 8 + i * 0.5, "Bb1", dur=0.5, vel=v)
    for b, v in [(9.5, 0.26), (11, 0.30), (12, 0.42), (13.5, 0.34)]:
        s.note("drum_lo", b, vel=v)
    for b, v in [(15, 0.38), (15.5, 0.50), (15.75, 0.60)]:       # pickup into the court
        s.note("tom", b, vel=v)
    s.note("timp", 15.5, "A2", dur=1, vel=0.45)

    # ---- Scene 3, 8-12 s (bars 5-6): the tiled court.  D minor, the ostinato drives.
    s.note("bd", 16, vel=0.84, **T)
    s.note("bd_big", 16, vel=0.60, **T)
    s.note("timp", 16, "D2", dur=3, vel=0.82, **T)
    s.note("harp", 16, "D2", dur=4, vel=0.8, **T)
    s.note("cb_sus", 16, "D2", dur=8.0, vel=0.56)
    s.note("vc_sus", 16, "D3", dur=8.0, vel=0.40, layer=0, lead=0.08)
    s.note("vc_sus", 16, "A3", dur=8.0, vel=0.34, layer=0, lead=0.08)
    V = {"X": 0.74, "x": 0.50, "o": 0.40}
    #                           1 e + a 2 e + a 3 e + a 4 e + a
    s.pattern("vc_spic", 16, "X.oxx.X.oxx.X.ox", "D3", V)
    s.pattern("vc_spic", 20, "F.oxx.E.oxx.X.ox", {"F": "F3", "E": "E3", "X": "D3", "x": "D3", "o": "D3"},
              dict(V, F=0.76, E=0.72))
    for bar in (16, 20):
        s.pattern("cb_spic", bar, "XxxXxxXx", "D2", {"X": 0.72, "x": 0.50}, step=0.5)
        for b, v in [(1.5, 0.52), (3, 0.56)]:
            s.note("drum_lo", bar + b, vel=v)
    s.note("drum_lo", 20, vel=0.60, **T)
    s.note("bd", 20, vel=0.56, **T)
    s.note("timp", 20, "D3", dur=2, vel=0.50, **T)
    for b, v in [(19.5, 0.36), (23, 0.42), (23.5, 0.52), (23.75, 0.62)]:
        s.note("tom", b, vel=v)
    s.note("timp", 23.5, "A2", dur=1, vel=0.50)

    # ---- Scene 4, 12-16 s (bars 7-8): the market street.  A notch up: Bb, then C;
    #      the three-note rise F - G (- A) starts in the cellos and a bell.
    for bar, bass, top, inner, bell, tp in [(24, "Bb1", "F3", "D3", "F4", "Bb2"),
                                            (28, "C2", "G3", "E3", "G4", "C3")]:
        s.note("bd", bar, vel=0.84, **T)
        s.note("timp", bar, tp, dur=3, vel=0.80, **T)
        s.note("drum_lo", bar, vel=0.62, **T)
        s.note("cb_sus", bar, bass, dur=4.0, vel=0.60)
        s.note("vc_sus", bar, top, dur=4.0, vel=0.64, layer=1)
        s.note("vc_sus", bar, inner, dur=4.0, vel=0.38, layer=0, lead=0.08, pan=-0.3)
        s.note("bells", bar, bell, dur=3, vel=0.50, **T)
        s.pattern("vc_spic", bar, "X.oxxoX.oxxoX.ox", {"X": top, "x": inner, "o": inner},
                  {"X": 0.84, "x": 0.60, "o": 0.48})
        s.pattern("cb_spic", bar, "XxxXxxXx", bass, {"X": 0.80, "x": 0.58}, step=0.5)
        for b, v in [(1.5, 0.58), (3, 0.62)]:
            s.note("drum_lo", bar + b, vel=v)
        for b, v in [(1, 0.34), (2.5, 0.36), (3.5, 0.40)]:
            s.note("tom", bar + b, vel=v)
    s.note("bd_big", 24, vel=0.60, **T)
    s.note("timp", 27, "Bb2", dur=1, vel=0.48)
    s.note("timp", 31, "C3", dur=1, vel=0.52)
    s.note("tom", 31.75, vel=0.50)

    # ---- Scene 5, 16-20 s (bars 9-10): fungus streets, the ice spell.  The floor
    #      drops out: glass, bowed metal, a few glockenspiel pings; the line lands on A.
    s.note("timp", 32, "D3", dur=3, vel=0.60, **T)
    s.note("bd", 32, vel=0.55, **T)
    s.note("harp", 32, "D2", dur=6, vel=0.70, **T)
    s.note("cb_sus", 32, "D2", dur=7.8, vel=0.30, layer=0)
    s.note("glass", 32, "A5", dur=7.6, vel=0.58, pan=-0.30)
    s.note("glass", 32, "D6", dur=7.6, vel=0.48, pan=0.30)
    s.note("glass", 34, "F5", dur=5.6, vel=0.50, pan=0.0)
    s.note("vibes", 32, "A5", dur=7.0, vel=0.52, pan=0.30)
    s.note("vibes", 34, "E6", dur=4.5, vel=0.40, pan=-0.30)
    for b, p, v in [(32, "D7", 0.64), (33.5, "A6", 0.50), (35, "F7", 0.46),
                    (36, "E7", 0.56), (37.5, "A6", 0.48), (39, "D7", 0.44)]:
        s.note("glock", b, p, dur=2, vel=v, tight=(b == 32))
    harp_cell = ["D4", "A4", "F4", "A4", "D4", "A4", "E4", "A4"]
    for i in range(16):
        if i > 0:
            s.note("harp", 32 + i * 0.5, harp_cell[i % 8], dur=1.5,
                   vel=0.30 + (0.08 if i % 8 in (0, 3, 6) else 0.0))
    s.note("harp", 36, "D2", dur=4, vel=0.56, **T)
    s.note("drum_lo", 36, vel=0.36, **T)

    # ---- Scene 6, 20-24 s (bars 11-12): tavern point, the shield spell.  Held
    #      breath on the dominant: tremolo A/E, a Bb creeping in, a slow heartbeat.
    s.note("timp", 40, "A2", dur=3, vel=0.62, **T)
    s.note("bd", 40, vel=0.56, **T)
    s.note("cb_sus", 40, "A1", dur=7.7, vel=0.56, shape=[(0, 0.8), (0.5, 0.7), (1, 1.0)])
    s.note("vn_trem", 40, "A4", dur=7.6, vel=0.56, shape=[(0, 0.5), (0.5, 0.6), (1, 1.0)])
    s.note("vc_trem", 40, "E4", dur=7.6, vel=0.46, layer=0, shape=[(0, 0.6), (0.5, 0.7), (1, 1.0)])
    s.note("vc_trem", 44, "A3", dur=3.6, vel=0.50, layer=1, shape=[(0, 0.35), (1, 1.0)])
    s.note("vc_trem", 44, "Bb3", dur=3.6, vel=0.46, layer=0, shape=[(0, 0.4), (1, 1.0)], pan=-0.4)
    s.note("vn_trem", 44, "E5", dur=3.6, vel=0.46, shape=[(0, 0.4), (1, 1.0)])
    for b in (42, 44, 46):
        s.note("drum_lo", b, vel=0.40, tight=(b == 44))
        s.note("drum_lo", b + 0.5, vel=0.28)
    for b, v in [(47, 0.40), (47.25, 0.48), (47.5, 0.60), (47.75, 0.74)]:
        s.note("tom", b, vel=v)
    s.note("timp", 47.5, "A2", dur=1, vel=0.60)

    # ---- Scene 7, 24-28 s (bars 13-14): the ash field.  Everything, D minor,
    #      then Bb - C under the F - G rise, bells tolling the cuts.
    s.note("bd_big", 48, vel=0.90, **T)
    s.note("timp", 48, "D2", dur=3, vel=0.88, **T)
    s.note("timp", 48, "D3", dur=2, vel=0.70, **T)
    s.sub(48, 0.8)
    s.note("gong", 48, "D3", dur=6, vel=0.62, **T)
    s.note("bells", 48, "D4", dur=4, vel=0.80, **T)
    s.note("bells", 48, "D5", dur=4, vel=0.55, **T)
    s.note("harp", 48, "D2", dur=4, vel=0.8, **T)
    s.note("cb_sus", 48, "D2", dur=4.0, vel=0.74)
    s.note("vc_sus", 48, "D3", dur=4.0, vel=0.66, layer=1)
    s.note("vc_sus", 48, "A3", dur=4.0, vel=0.62, layer=1, pan=-0.3)
    V = {"X": 0.92, "x": 0.64, "o": 0.52, "F": 0.92, "E": 0.88}
    s.pattern("vc_spic", 48, "F.oxxoE.oxxoX.ox", {"F": "F3", "E": "E3", "X": "D3", "x": "D3", "o": "D3"}, V)
    s.pattern("vc_spic", 48, "F.....E.....X...", {"F": "F4", "E": "E4", "X": "D4"}, {"F": 0.70, "E": 0.66, "X": 0.66})
    s.pattern("cb_spic", 48, "XxxXxxXx", "D2", {"X": 0.84, "x": 0.60}, step=0.5)
    for half, bass, top, inner, bell, tp in [(52, "Bb1", "F3", "D3", "F4", "Bb2"),
                                             (54, "C2", "G3", "E3", "G4", "C3")]:
        s.note("bd", half, vel=0.86, **T)
        s.note("timp", half, tp, dur=2, vel=0.84, **T)
        s.note("cb_sus", half, bass, dur=2.0, vel=0.76)
        s.note("vc_sus", half, top, dur=2.0, vel=0.70, layer=1)
        s.note("vc_sus", half, inner, dur=2.0, vel=0.50, layer=1, pan=-0.3)
        s.note("bells", half, bell, dur=3, vel=0.62, **T)
        s.pattern("vc_spic", half, "X.oxxoXo", {"X": top, "x": inner, "o": inner}, V)
        s.pattern("vc_spic", half, "X.....X.", "D4" if half == 52 else "E4", {"X": 0.70})
        s.pattern("cb_spic", half, "XxxX", bass, {"X": 0.84, "x": 0.62}, step=0.5)
    for b, v in [(49.5, 0.74), (51, 0.76), (52, 0.78), (53.5, 0.74), (54, 0.78), (55, 0.74)]:
        s.note("drum_lo", b, vel=v, tight=(b in (52, 54)))
    for b, v in [(49, 0.46), (50, 0.50), (50.5, 0.46), (51.5, 0.50), (53, 0.50)]:
        s.note("tom", b, vel=v)
    s.note("bd", 50, vel=0.60)
    s.note("timp", 49.5, "D3", dur=1, vel=0.50)
    s.note("timp", 51, "A2", dur=1, vel=0.56)
    for b, v in [(55, 0.50), (55.25, 0.58), (55.5, 0.68), (55.75, 0.80)]:
        s.note("tom", b, vel=v)
    s.note("timp", 55.5, "A2", dur=1, vel=0.70)

    # ---- Outro, 28-30 s (bar 15): the last hit, open fifth on D, rings out.
    s.note("bd_big", 56, vel=0.90, **T)
    s.note("timp", 56, "D2", dur=4, vel=0.88, **T)
    s.note("timp", 56, "D3", dur=4, vel=0.72, **T)
    s.sub(56, 0.85)
    s.note("gong", 56, "D3", dur=4, vel=0.70, **T)
    s.note("bells", 56, "D4", dur=4, vel=0.90, **T)
    s.note("bells", 56, "A4", dur=4, vel=0.72, **T)
    s.note("bells", 56, "D5", dur=4, vel=0.52, **T)
    s.note("harp", 56, "D2", dur=4, vel=0.85, **T)
    s.note("harp", 56.04, "A2", dur=4, vel=0.75, **T)
    s.note("harp", 56.08, "D4", dur=4, vel=0.60, **T)
    s.note("cb_spic", 56, "D2", dur=0.75, vel=0.80)
    s.note("vc_spic", 56, "D3", dur=0.75, vel=0.80)
    s.note("cb_sus", 56, "D2", dur=1.2, vel=0.72, release=1.1, shape=[(0, 1.0), (1, 0.6)])
    s.note("vc_sus", 56, "D3", dur=1.0, vel=0.62, layer=1, release=1.1, shape=[(0, 1.0), (1, 0.6)])
    s.note("vc_sus", 56, "A3", dur=1.0, vel=0.56, layer=1, release=1.1, shape=[(0, 1.0), (1, 0.6)], pan=-0.3)
    return s


# --------------------------------------------------------------------------
# Rendering
# --------------------------------------------------------------------------
def choose_zone(inst_name, inst, freq, layer, rr_state):
    zones = inst["zones"]
    max_shift = inst.get("max_shift", 3.2)
    layers = sorted(set(z[3] for z in zones), key=lambda l: abs(l - layer))
    for lay in layers:
        cands = [z for z in zones if z[3] == lay]
        if freq is None:
            pick = cands
        else:
            dist = [abs(12 * np.log2(freq / hz(z[2]))) for z in cands]
            best = min(dist)
            if best > max_shift:
                continue
            pick = [z for z, d in zip(cands, dist) if d - best < 1e-6]
        k = (inst_name, lay, None if freq is None else pick[0][2])
        i = rr_state.get(k, 0)
        rr_state[k] = i + 1
        return pick[i % len(pick)]
    raise ValueError("%s: no sample within %.1f semitones of %.1f Hz" % (inst_name, max_shift, freq))


def render_note(inst, s, ev, rng):
    """Returns (stereo array, lead time in s before the grid point)."""
    kind = inst["kind"]
    vel = ev["vel"]
    freq = None if ev["pitch"] is None else hz(ev["pitch"])
    cents = ev.get("detune", 0.0)
    if s.root is None:
        ratio = 2.0 ** ((inst.get("tune", 0.0) + ev.get("tune", 0.0)) / 12.0)
    else:
        ratio = freq / s.root * 2.0 ** (cents / 1200.0)
    step = ratio * s.sr / SR
    dur = ev["dur"] * BEAT
    lead = s.lead / ratio
    rel = ev.get("release", inst.get("release", 0.3))
    skip = 0
    if kind == "short":
        if ev.get("tight") and lead > 0.008:    # on a cut: start inside the bow attack
            skip = int((lead - 0.008) * SR)
            lead = 0.008
        hold = max(0.03, 0.45 * dur)
        tau = max(0.02, 0.28 * dur)
        total = lead + hold + 7.0 * tau
    elif kind == "perc":
        total = lead + dur + rel
    else:
        lead = lead + ev.get("lead", 0.0)
        total = lead + dur + rel
    bend = ev.get("bend")
    n = int(total * SR) + 1
    x = resample(s, step, skip + n + (int(0.06 * n) + 64 if bend else 0))[skip:]
    if bend:
        # slow pitch drift: time-varying read position (cents at start -> end)
        c = np.linspace(bend[0], bend[1], n)
        pos = np.concatenate([[0.0], np.cumsum(2.0 ** (c / 1200.0))[:-1]])
        pos = pos[pos < len(x) - 1]
        i0 = pos.astype(np.int64)
        fr = (pos - i0)[:, None]
        x = x[i0] * (1 - fr) + x[i0 + 1] * fr
    x = x[:n].copy()
    n = len(x)
    t = np.arange(n) / float(SR)
    env = np.ones(n)
    if kind == "short":
        fade = min(n, int(0.006 * SR))
        env[:fade] *= np.linspace(0.0, 1.0, fade)
        d = t - (lead + hold)
        env *= np.where(d > 0, np.exp(-np.maximum(d, 0) / tau), 1.0)
    elif kind == "perc":
        fade = min(n, 24)
        env[:fade] *= np.linspace(0.0, 1.0, fade)
        d = (t - (lead + dur)) / rel
        env *= np.where(d > 0, np.exp(-6.0 * np.clip(d, 0, None)) * (1 - np.clip(d, 0, 1)) ** 0.5, 1.0)
    else:
        att = ev.get("attack", inst.get("attack", 0.03))
        a = np.clip(t / att, 0, 1)
        env *= 0.5 - 0.5 * np.cos(np.pi * a)
        d = np.clip((t - (lead + dur)) / rel, 0, 1)
        env *= (0.5 + 0.5 * np.cos(np.pi * d)) ** 1.5
        shape = ev.get("shape")
        if shape:
            xs = [lead + p * dur for p, _ in shape]
            env *= np.interp(t, xs, [g for _, g in shape])
    amp = db(inst["gain"] + ev.get("gain", 0.0)) * vel ** 1.5
    pan = float(np.clip(inst["pan"] + ev.get("pan", 0.0), -1, 1))
    th = (pan + 1) * np.pi / 4
    x *= (env * amp)[:, None]
    x[:, 0] *= np.cos(th) * np.sqrt(2)
    x[:, 1] *= np.sin(th) * np.sqrt(2)
    return x, lead


def sub_hit(level):
    """Sine dropping 58 -> 36.7 Hz (D1) with a 0.7 s decay; reinforces a drum hit."""
    n = int(1.4 * SR)
    t = np.arange(n) / float(SR)
    f = 36.71 + (58.0 - 36.71) * np.exp(-t / 0.035)
    ph = 2 * np.pi * np.cumsum(f) / SR
    y = np.sin(ph) * np.exp(-t / 0.28) * np.clip(t / 0.004, 0, 1) * (1 - t / t[-1])
    return np.stack([y, y], axis=1) * db(-19.0) * level


def make_hall_ir(seed):
    """Algorithmic hall: 24 ms pre-delay, sparse early reflections, ~2.1 s
    decorrelated tail whose high bands decay faster (dark tail)."""
    rng = np.random.default_rng(seed)
    n = int(3.4 * SR)
    t = np.arange(n) / float(SR)
    bands = [(None, 180, 2.5), (180, 700, 2.3), (700, 2200, 2.0), (2200, 5500, 1.35), (5500, None, 0.75)]
    ir = np.zeros((n, 2))
    for ch in range(2):
        noise = rng.standard_normal(n)
        for lo, hi, rt in bands:
            if lo is None:
                sos = signal.butter(2, hi, "lowpass", fs=SR, output="sos")
            elif hi is None:
                sos = signal.butter(2, lo, "highpass", fs=SR, output="sos")
            else:
                sos = signal.butter(2, [lo, hi], "bandpass", fs=SR, output="sos")
            ir[:, ch] += signal.sosfilt(sos, noise) * np.exp(-6.9078 * t / rt)
    ir *= (1.0 - np.exp(-t / 0.035))[:, None]              # diffuse build-up
    ir /= np.sqrt((ir ** 2).sum(axis=0))[None, :]
    early = np.zeros((n, 2))
    for ch in range(2):
        for k in range(12):
            d = int(rng.uniform(0.007, 0.085) * SR)
            a = 0.5 * 0.82 ** k * rng.choice([-1.0, 1.0])
            early[d:d + 5, ch] += a * np.hanning(7)[1:6]
    early *= 0.30 / np.sqrt((early ** 2).sum(axis=0))[None, :]
    ir = ir + early
    pre = int(0.024 * SR)
    ir = np.vstack([np.zeros((pre, 2)), ir])[:n]
    ir = signal.sosfilt(np.vstack([biquad("hp", 130), biquad("lp", 9000)]), ir, axis=0)
    ir *= (np.clip((t[-1] - t) / 0.3, 0, 1) ** 2)[:, None]
    return ir / np.sqrt((ir ** 2).sum(axis=0))[None, :]


def k_weight(x):
    sos = np.array([[1.53512485958697, -2.69169618940638, 1.19839281085285, 1.0, -1.69065929318241, 0.73248077421585],
                    [1.0, -2.0, 1.0, 1.0, -1.99004745483398, 0.99007225036621]])
    return signal.sosfilt(sos, x, axis=0)


def lufs(x):
    """Integrated loudness, ITU-R BS.1770-4 (K-weighting, 400 ms blocks, gating)."""
    y = k_weight(x)
    blk, hop = int(0.4 * SR), int(0.1 * SR)
    p = np.array([np.mean(y[i:i + blk] ** 2, axis=0).sum() for i in range(0, len(y) - blk + 1, hop)])
    l = -0.691 + 10 * np.log10(np.maximum(p, 1e-12))
    keep = l > -70.0
    if not keep.any():
        return -120.0
    rel = -0.691 + 10 * np.log10(p[keep].mean()) - 10.0
    keep &= l > rel
    return float(-0.691 + 10 * np.log10(p[keep].mean()))


def limiter(x, ceiling, look_ms=8.0, release_ms=180.0):
    """Look-ahead peak limiter. Returns (limited, max gain reduction in dB)."""
    peak = np.abs(x).max(axis=1)
    need = np.minimum(1.0, ceiling / np.maximum(peak, 1e-12))
    L = int(SR * look_ms / 1000.0)
    g = minimum_filter1d(need, size=2 * L + 1, mode="nearest")
    # exponential release (gain only recovers slowly)
    out = g.copy()
    coef = 1.0 - np.exp(-1.0 / (SR * release_ms / 1000.0))
    idx = np.flatnonzero(g < 1.0)
    if len(idx):
        cur = 1.0
        lst = out.tolist()
        gl = g.tolist()
        for i in range(int(idx[0]), len(lst)):
            cur = cur + (1.0 - cur) * coef
            if gl[i] < cur:
                cur = gl[i]
            lst[i] = cur
        out = np.array(lst)
    out = uniform_filter1d(out, size=L, mode="nearest")
    out = np.minimum(out, need)
    return x * out[:, None], float(-to_db(out.min()))


def true_peak(x):
    return float(np.abs(signal.resample_poly(x, 4, 1, axis=0)).max())


def write_wav16(path, x):
    w = wave.open(path, "wb")
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(np.clip(np.round(x * 32767.0), -32767, 32767).astype("<i2").tobytes())
    w.close()


def render(report=True, stems_dir=None):
    rng = np.random.default_rng(SEED)
    score = build_score()
    n_total = int((PRE_S + TOTAL_S + TAIL_S) * SR)
    buses = {name: np.zeros((n_total, 2)) for name in INSTRUMENTS}
    buses["_sub"] = np.zeros((n_total, 2))
    rr_state, used = {}, {}
    for ev in score.events:
        name = ev["inst"]
        t = ev["beat"] * BEAT
        if name == "_sub":
            x, lead = sub_hit(ev["vel"]), 0.0
        else:
            inst = INSTRUMENTS[name]
            ev = dict(ev)
            if any(abs(t - c) < 1e-9 for c in CUTS_S):
                ev["tight"] = True              # everything written on a cut sits on the grid
            if not ev.get("tight") and ev["beat"] > 0:
                sig = inst.get("sigma_ms", 0.0) / 1000.0
                t += float(np.clip(rng.normal(0.0, sig), -2.5 * sig, 2.5 * sig)) if sig > 0 else 0.0
                ev["vel"] = float(np.clip(ev["vel"] * (1.0 + rng.normal(0.0, 0.05)), 0.02, 1.0))
                if inst["kind"] == "short":
                    ev["detune"] = float(rng.normal(0.0, 3.0))
            split = inst["layer_split"]
            layer = ev.get("layer", int(np.searchsorted(split, ev["vel"], side="right")))
            freq = None if ev["pitch"] is None else hz(ev["pitch"])
            zone = choose_zone(name, inst, freq, layer, rr_state)
            s = load_sample(name, zone)
            used[(zone[0], zone[1])] = name
            x, lead = render_note(inst, s, ev, rng)
        i0 = int(round((PRE_S + t - lead) * SR))
        if i0 < 0:
            x, i0 = x[-i0:], 0
        x = x[:max(0, n_total - i0)]
        buses[name][i0:i0 + len(x)] += x

    dry = np.zeros((n_total, 2))
    send = np.zeros((n_total, 2))
    stems = {}
    for name, bus in buses.items():
        if name == "_sub":
            dry += bus
            stems[name] = bus
            continue
        inst = INSTRUMENTS[name]
        bus = apply_eq(bus, inst["eq"])
        stems[name] = bus
        dry += bus
        send += bus * db(inst["send"])
    ir = make_hall_ir(SEED + 1)
    wet = np.stack([signal.fftconvolve(send[:, c], ir[:, c])[:n_total] for c in range(2)], axis=1)
    wet = (0.85 * wet + 0.15 * wet[:, ::-1]) * db(REVERB_DB)
    mix = dry + wet
    # master: sub-sonic filter and a broad, gentle dip where the sound effects live
    mix = apply_eq(mix, [("hp", 24), ("peak", 2600, -2.0, 0.6), ("hs", 9000, 1.5)])
    i0 = int(PRE_S * SR)
    out = mix[i0:i0 + N_OUT].copy()
    # clean start, and a ring-out that reaches true silence before 30.0 s
    out[:32] *= (0.5 - 0.5 * np.cos(np.pi * np.arange(32) / 32.0))[:, None]
    # (players damping the ringing metal and skins, then a short closing fade)
    t = np.arange(N_OUT) / float(SR)
    damp = db(-RING_DAMP_DB_S * np.clip(t - 28.4, 0, None))
    f = np.clip((t - 29.5) / (29.94 - 29.5), 0, 1)
    out *= (damp * (0.5 + 0.5 * np.cos(np.pi * f)))[:, None]
    # loudness, limiter, true-peak guard
    gr, master_gain = 0.0, 1.0
    lim = out
    for _ in range(3):
        g = db(TARGET_LUFS - lufs(lim))
        out *= g
        master_gain *= g
        lim, gr = limiter(out, db(CEILING_DB))
    tp = true_peak(lim)
    if tp > db(TRUE_PEAK_DB):
        lim *= db(TRUE_PEAK_DB) / tp
    # 16-bit with TPDF dither; the last 50 ms are exactly zero
    drng = np.random.default_rng(SEED + 2)
    q = lim * 32767.0 + (drng.random(lim.shape) - drng.random(lim.shape))
    q = np.clip(np.round(q), -32767, 32767).astype("<i2")
    q[N_OUT - int(0.055 * SR):] = 0
    os.makedirs(MUSIC_DIR, exist_ok=True)
    w = wave.open(OUT_WAV, "wb")
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(q.tobytes())
    w.close()
    write_sources(used)
    if stems_dir:                       # debugging aid: dry stems + reverb return
        os.makedirs(stems_dir, exist_ok=True)
        for name, bus in list(stems.items()) + [("reverb", wet)]:
            write_wav16(os.path.join(stems_dir, name.strip("_") + ".wav"), bus[i0:i0 + N_OUT] * master_gain)
    if report:
        print("wrote %s (%d frames)" % (OUT_WAV, len(q)))
        print("master gain %.2f dB" % to_db(master_gain))
        print("pre-limiter peak per scene (dBFS): " + " ".join(
            "%.1f" % to_db(np.abs(out[int(c * SR):int(min(TOTAL_S, c + 4) * SR)]).max()) for c in CUTS_S))
        print("events %d, samples used %d, limiter max gain reduction %.2f dB" % (len(score.events), len(used), gr))
        print("stems: peak dBFS / RMS dBFS per 4 s scene (pre-master gain)")
        for name, bus in stems.items():
            b = bus[i0:i0 + N_OUT]
            sc = " ".join("%6.1f" % to_db(np.sqrt(np.mean(b[int(c * SR):int((c + 4) * SR)] ** 2)))
                          for c in CUTS_S)
            print("  %-8s pk %6.1f | %s" % (name, to_db(np.abs(b).max()), sc))
        b = wet[i0:i0 + N_OUT]
        print("  %-8s pk %6.1f | %s" % ("reverb", to_db(np.abs(b).max()), " ".join(
            "%6.1f" % to_db(np.sqrt(np.mean(b[int(c * SR):int((c + 4) * SR)] ** 2))) for c in CUTS_S)))
        unused = [(r, p) for _n, r, p in all_files() if (r, p) not in used]
        if unused:
            print("listed but unused by the score:")
            for r, p in unused:
                print("   ", r, p)
    return used


# --------------------------------------------------------------------------
# Sources list, fetch, prune
# --------------------------------------------------------------------------
def write_sources(used):
    lines = ["# Music sample sources", "",
             "Samples used by `tools/music/showcase.py` to render `art/music/showcase-30s.wav`.",
             "Every file is an individual WAV from one of two Versilian Studios libraries, both",
             "released under **CC0 1.0 Universal** (public-domain dedication). No other audio",
             "sources are used; this file is regenerated by the script on every render, from the",
             "samples the score actually played.", ""]
    for repo, info in REPOS.items():
        lines += ["- **%s** (%s): %s, commit `%s`. Licence: %s." % (
            repo, info["name"], info["url"], info["commit"], info["licence"])]
    lines += ["", "Credit (requested by the VSCO 2 CE readme, not required by CC0): Versilian Studios / Sam Gossner.",
              "", "Files live under `art/music/samples/<library>/<path in repository>`.", ""]
    total = 0
    rows = []
    for name, repo, rel in all_files():
        if (repo, rel) not in used:
            continue
        size = os.path.getsize(os.path.join(SAMPLES_DIR, repo, rel))
        total += size
        rows.append("| %s | %s | `%s` | %.2f | CC0 1.0 | %s |" % (
            INSTRUMENTS[name]["label"], repo, rel, size / 1e6, raw_url(repo, rel)))
    lines += ["%d files, %.1f MB." % (len(rows), total / 1e6), "",
              "| Instrument | Library | File | MB | Licence | URL |", "|---|---|---|---|---|---|"] + rows + [""]
    with open(SOURCES_MD, "w") as f:
        f.write("\n".join(lines))


def fetch():
    total = 0
    for _name, repo, rel in all_files():
        dst = os.path.join(SAMPLES_DIR, repo, rel)
        if not (os.path.exists(dst) and os.path.getsize(dst) > 1000):
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            subprocess.run(["curl", "-sfL", "-A", "generic-client", "--retry", "3", "-o", dst,
                            raw_url(repo, rel)], check=True)
            print("fetched", repo, rel)
        total += os.path.getsize(dst)
    print("%d files, %.1f MB in %s" % (len(all_files()), total / 1e6, SAMPLES_DIR))


def prune():
    keep = set(os.path.join(SAMPLES_DIR, repo, rel) for _n, repo, rel in all_files())
    removed = 0
    for dp, _dn, fn in os.walk(SAMPLES_DIR, topdown=False):
        for f in fn:
            p = os.path.join(dp, f)
            if p not in keep:
                os.remove(p)
                removed += 1
        if not os.listdir(dp):
            os.rmdir(dp)
    print("removed %d unlisted files" % removed)


# --------------------------------------------------------------------------
# Verification (reads the WAV back from disk)
# --------------------------------------------------------------------------
def low_band_onset(mono, cut_s):
    """Onset of the low-band (30-250 Hz) energy envelope near a cut.

    Envelope = band energy in a centred 30 ms window (long enough to average out
    the beating between low partials; a step in energy crosses its half-way point
    exactly at the step).  The onset is the first upward crossing, within +/-80 ms
    of the cut, of the half-way level between the quietest point just before the
    cut and the loudest point just after it.
    Returns (onset in ms relative to the cut, rise in dB, level reached in dBFS)."""
    lo, hi = int((cut_s - 0.25) * SR), int((cut_s + 0.35) * SR)
    pad = max(0, -lo)
    seg = np.concatenate([np.zeros(pad), mono[max(0, lo):hi]])
    sos = signal.butter(4, [30, 250], "bandpass", fs=SR, output="sos")
    energy = uniform_filter1d(signal.sosfiltfilt(sos, seg) ** 2, int(0.030 * SR), mode="constant")
    tt = (np.arange(len(seg)) + lo) / float(SR) - cut_s
    base = energy[(tt >= -0.08) & (tt <= 0.01)].min()
    top = energy[(tt >= -0.03) & (tt <= 0.08)].max()
    half = base + 0.5 * (top - base)
    win = np.flatnonzero((tt >= -0.08) & (tt <= 0.08))
    up = [i for i in win[1:] if energy[i - 1] < half <= energy[i]]
    onset = 1000.0 * tt[up[0]] if up else float("nan")
    return onset, 10 * np.log10(top / max(base, 1e-12)), 10 * np.log10(top)


def spectrogram_png(mono, path):
    from PIL import Image, ImageDraw
    nfft, hop = 8192, 480
    f, t, z = signal.stft(mono, fs=SR, nperseg=nfft, noverlap=nfft - hop, window="hann",
                          boundary="zeros", padded=True)
    mag = to_db(np.abs(z))
    height, width = 640, 1500
    fmin, fmax = 25.0, 20000.0
    rows = np.geomspace(fmin, fmax, height)
    cols = np.linspace(0, TOTAL_S, width, endpoint=False)
    ci = np.clip(np.searchsorted(t, cols), 0, len(t) - 1)
    img = np.zeros((height, width))
    edges = np.geomspace(fmin, fmax, height + 1)
    for r in range(height):
        a = np.searchsorted(f, edges[r])
        b = max(a + 1, np.searchsorted(f, edges[r + 1]))
        img[r] = mag[a:b].max(axis=0)[ci]
    top = img.max()
    v = np.clip((img - (top - 80.0)) / 80.0, 0, 1)[::-1]
    stops = np.array([[0, 0, 4], [40, 11, 84], [101, 21, 110], [159, 42, 99], [212, 72, 66],
                      [245, 125, 21], [250, 193, 39], [252, 255, 164]], dtype=float)
    xi = v * (len(stops) - 1)
    i0 = np.clip(xi.astype(int), 0, len(stops) - 2)
    fr = (xi - i0)[..., None]
    rgb = (stops[i0] * (1 - fr) + stops[i0 + 1] * fr).astype(np.uint8)
    ml, mt, mb = 70, 24, 30
    canvas = Image.new("RGB", (width + ml + 10, height + mt + mb), (12, 12, 16))
    canvas.paste(Image.fromarray(rgb), (ml, mt))
    d = ImageDraw.Draw(canvas)
    ypos = lambda hz_: mt + height - 1 - int(np.log(hz_ / fmin) / np.log(fmax / fmin) * (height - 1))
    for hz_ in (50, 100, 200, 500, 1000, 2000, 5000, 10000):
        y = ypos(hz_)
        band = hz_ in (1000, 5000)
        d.line([(ml, y), (ml + width, y)], fill=(90, 220, 255) if band else (70, 70, 80), width=1)
        d.text((6, y - 6), "%d Hz" % hz_, fill=(90, 220, 255) if band else (200, 200, 200))
    for c in CUTS_S:
        x = ml + int(c / TOTAL_S * width)
        d.line([(x, mt), (x, mt + height)], fill=(255, 255, 255), width=1)
        d.text((x + 3, 6), "%g s" % c, fill=(255, 255, 255))
    d.text((ml + 4, mt + height + 8), "showcase-30s.wav  log-frequency spectrogram, 80 dB range; "
           "cyan lines bracket the 1-5 kHz SFX band; white lines = picture cuts", fill=(200, 200, 200))
    canvas.save(path)


def verify(png=None):
    w = wave.open(OUT_WAV, "rb")
    ch, sw, sr, nframes = w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()
    raw = np.frombuffer(w.readframes(nframes), "<i2").reshape(-1, ch)
    w.close()
    x = raw.astype(np.float64) / 32768.0
    mono = x.mean(axis=1)
    ok = True

    def check(label, cond, detail):
        print("  [%s] %s: %s" % ("ok" if cond else "FAIL", label, detail))
        return cond

    print("file: %s" % OUT_WAV)
    ok &= check("format", (ch, sw, sr) == (2, 2, 48000), "%d ch, %d-bit, %d Hz" % (ch, sw * 8, sr))
    ok &= check("length", nframes == N_OUT, "%d frames = %.6f s" % (nframes, nframes / float(sr)))
    pk = np.abs(raw.astype(np.int32)).max()
    ok &= check("sample peak <= -1 dBFS", to_db(pk / 32768.0) <= -1.0, "%.2f dBFS" % to_db(pk / 32768.0))
    tp = true_peak(x)
    ok &= check("true peak (4x) <= -1 dBTP", to_db(tp) <= -0.95, "%.2f dBTP" % to_db(tp))
    ok &= check("clipped samples", int((np.abs(raw.astype(np.int32)) >= 32767).sum()) == 0,
                "%d at full scale" % int((np.abs(raw.astype(np.int32)) >= 32767).sum()))
    dc = x.mean(axis=0)
    ok &= check("DC offset", np.abs(dc).max() < 1e-4, "L %.2e  R %.2e" % (dc[0], dc[1]))
    first = np.abs(raw[:int(0.010 * SR)].astype(np.int32)).max()
    ok &= check("starts at t=0", first > 300, "peak in first 10 ms = %.1f dBFS" % to_db(first / 32768.0))
    last = np.abs(raw[-int(0.050 * SR):].astype(np.int32)).max()
    ok &= check("last 50 ms silent", last == 0, "max |sample| = %d" % last)
    rms_all = np.sqrt(np.mean(x ** 2))
    print("  integrated loudness %.2f LUFS (BS.1770), RMS %.2f dBFS, crest %.1f dB" % (
        lufs(x), to_db(rms_all), to_db(pk / 32768.0) - to_db(rms_all)))
    print("  RMS per scene (dBFS, both channels):")
    names = ["pier", "gate", "court", "market", "ice", "shield", "finale", "outro"]
    scene = []
    for i, c in enumerate(CUTS_S):
        e = min(TOTAL_S, c + 4.0)
        seg = x[int(c * SR):int(e * SR)]
        scene.append(to_db(np.sqrt(np.mean(seg ** 2))))
        print("    %4.0f-%2.0f s %-7s %6.2f  peak %6.2f" % (c, e, names[i], scene[-1], to_db(np.abs(seg).max())))
    ok &= check("finale is the loudest scene", int(np.argmax(scene[:7])) == 6, "max = %s" % names[int(np.argmax(scene[:7]))])
    thin = sorted(np.argsort(scene[:7])[:2].tolist())
    ok &= check("16 s and 20 s scenes are the thinnest", thin == [4, 5], "two quietest = %s" % [names[i] for i in thin])
    print("  low-band (30-250 Hz) onsets at the cuts:")
    for c in CUTS_S:
        ms, rise, top = low_band_onset(mono, c)
        ok &= check("cut %4.1f s" % c, abs(ms) <= 10.0, "onset %+5.1f ms, rise %4.1f dB, level %5.1f dBFS" % (ms, rise, top))
    # spectral balance
    f, p = signal.welch(mono, fs=SR, nperseg=16384)
    tot = p.sum()
    bands = [(20, 250), (250, 1000), (1000, 5000), (5000, 20000)]
    print("  energy share: " + ", ".join("%d-%d Hz %.1f%% (%.1f dB)" % (
        a, b, 100 * p[(f >= a) & (f < b)].sum() / tot, 10 * np.log10(p[(f >= a) & (f < b)].sum() / tot))
        for a, b in bands))
    if png:
        spectrogram_png(mono, png)
        print("  spectrogram: %s" % png)
    print("RESULT: %s" % ("all checks passed" if ok else "CHECK FAILURES"))
    return ok


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "render"
    if cmd == "fetch":
        fetch()
    elif cmd == "render":
        render(stems_dir=sys.argv[2] if len(sys.argv) > 2 else None)
    elif cmd == "verify":
        sys.exit(0 if verify(sys.argv[2] if len(sys.argv) > 2 else None) else 1)
    elif cmd == "prune":
        prune()
    else:
        sys.exit(__doc__)
