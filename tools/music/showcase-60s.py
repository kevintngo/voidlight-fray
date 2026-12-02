#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Voidlight 2 - soundtrack for the 60 s cut of the showcase reel.

D minor, 120 BPM, 4/4, 30 bars = exactly 60.000 s.  A shorter re-cut of the
72 s score (tools/music/showcase-72s.py, which this file is derived from but
does not import and does not change): the same instruments and mix, the same
three-note theme (D E F / E C D), hinted at in the open, sung in the two
breathers (the second time lifted into D major) and played in full in the
finale.  The fights drive as they do there: a motor of cello sixteenths and
contrabass eighths accented 3+3+2 under the drums, which stops only for a held
breath before a blow and for the two breathers, two bars each, the only rests.

Picture map (seconds; every cut is on a bar line, HITS_S are the accents; those
marked * fall under a loud sound effect of the picture's own (SFX_S), so the
music gives them weight and nothing bright):

     0- 4  cold open, the dive        hit 0.0, the big impact 1.0*, then a chase with sword blows
     4-10  sword work, the Riftblade  cut 4.0; the climb 6.25-7.25 (eight quick cuts), a held breath,
                                      the giant cut 8.0*; it rings, then picks up into 10
    10-16  lightning storm            hit 10.0, rain on the harp, bolts off the beat 10.9-13.4,
                                      the discharge 14.0*, a bar of sword work
    16-22  black hole                 cut 16.0, a growing pull, it goes off 20.0*, falls away
    22-26  the ground splits          cut 22.0, the slam 22.5*, sword blows, roll into 26
    26-30  breather 1, glowing meadow no drums, no ostinato; swell into 30
    30-36  fire tornado               hit 30.0, building and turning, the burst 34.0*, a bar to settle
    36-40  second hero, sword work    cut 36.0, lighter and quick, no big hit
    40-44  second hero's dive         cut 40.0, a leap and a hang in the air, the impact 42.0*, smoke
    44-48  breather 2, rock bridge    the tune in the major, rising into 48
    48-56  finale                     hit 48.0, sword work; the storm is called 50.25, bolts 50.9-53.4,
                                      its discharge 54.0*, a short stop 55.75
    56-60  the last hit               the biggest, at 56.0*; its chord rings out, silent by 59.6

Every sound is a CC0 sampled instrument from the Versilian libraries
(VSCO-2-CE and VCSL, both CC0 1.0 Universal).  Nothing is synthesised except
mixing tools: envelopes, EQ, the hall impulse response, the bus limiter and a
short sub-sine under the biggest drum hits.  This script downloads nothing and
deletes nothing: it only reads sample files already under art/music/samples/.

    python3 tools/music/showcase-60s.py check     # are all listed sample files on disk?
    python3 tools/music/showcase-60s.py render [stems_dir]   # -> art/music/showcase-60s.wav + SOURCES-60s.md
    python3 tools/music/showcase-60s.py verify [spectrogram.png]

Deterministic: fixed seed, no wall-clock or environment dependence.
Python 3.9+, numpy, scipy (Pillow only for the verify spectrogram).
"""
import os
import re
import struct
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
BARS = 30
TOTAL_S = BARS * 4 * BEAT            # 60.0 s
N_OUT = int(round(TOTAL_S * SR))     # 2,880,000 samples
PRE_S = 0.5                          # render head-room before t=0 (cropped)
TAIL_S = 4.0                         # render tail after 60 s (cropped)
SEED = 20261201
# name, start, end (s).  The last hit and its ring-out are kept apart from the finale.
SECTIONS = [("open", 0.0, 4.0), ("riftblade", 4.0, 10.0), ("storm", 10.0, 16.0), ("black hole", 16.0, 22.0),
            ("ground", 22.0, 26.0), ("breather 1", 26.0, 30.0), ("tornado", 30.0, 36.0), ("hero 2", 36.0, 40.0),
            ("dive", 40.0, 44.0), ("breather 2", 44.0, 48.0), ("finale", 48.0, 56.0), ("last hit", 56.0, 58.0),
            ("ring-out", 58.0, 60.0)]
CUTS_S = [0.0, 4.0, 10.0, 16.0, 22.0, 26.0, 30.0, 36.0, 40.0, 44.0, 48.0, 56.0]
# the accents the picture is cut to: the cuts that are struck, and the blows inside the scenes
HITS_S = [0.0, 1.0, 4.0, 8.0, 10.0, 14.0, 16.0, 20.0, 22.0, 22.5, 30.0, 34.0, 36.0, 40.0, 42.0, 48.0, 54.0, 56.0]
BIGGEST_HIT_S = 56.0
# the accents that fall under a loud sound effect of the picture's own: these are struck low,
# with no more than this share of the energy of their first 250 ms above 1 kHz (verify)
SFX_S = [1.0, 8.0, 14.0, 20.0, 22.5, 34.0, 42.0, 54.0, 56.0]
SFX_BRIGHT_DB = -15.0
TIGHT_S = sorted(set(CUTS_S + HITS_S))   # anything written on these times is not humanised

REVERB_DB = -4.0                     # hall return level
RING_FROM_S = 57.4                   # the last chord (struck at 56.0) is damped from here
RING_DAMP_DB_S = 5.0                 # extra decay of the last chord
FADE_S = (57.8, 59.56)               # closing fade
SILENT_FROM_S = 59.6                 # nothing but silence from here to the end
TARGET_LUFS = -17.0                  # integrated, BS.1770 K-weighted
CEILING_DB = -1.3                    # limiter ceiling (sample peak)
TRUE_PEAK_DB = -1.0                  # hard requirement, checked 4x oversampled

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
MUSIC_DIR = os.path.join(ROOT, "art", "music")
SAMPLES_DIR = os.path.join(MUSIC_DIR, "samples")
OUT_WAV = os.path.join(MUSIC_DIR, "showcase-60s.wav")
SOURCES_MD = os.path.join(MUSIC_DIR, "SOURCES-60s.md")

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
    """Where a sample file came from; only written into the sources list, never fetched here."""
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
    gain=-19.0, pan=0.0, width=0.5, send=-17.0, layer_split=[0.62], sigma_ms=4.0,
    eq=[("hp", 34), ("peak", 2500, -6.0, 0.7), ("hs", 6000, -3.0)],
    zones=_zones(VSCO, "Strings/Solo Contrabass/Spic", "BKCtbss_Spic_{n}_{v}_{r}.wav",
                 [("D1", "D2"), ("C1", "C2"), ("A#0", "Bb1"), ("E1", "E2")], ["v1", "v3"], ["rr1", "rr2"]))

INSTRUMENTS["cb_sus"] = dict(
    label="Solo contrabass, sustain (non vibrato)", kind="sus", env_ms=30,
    gain=-22.5, pan=0.0, width=0.5, send=-18.0, layer_split=[0.5], attack=0.02, release=0.45,
    eq=[("hp", 34), ("hs", 1200, -6.0)],
    zones=[(VSCO, "Strings/Solo Contrabass/SusNV/BKCtbss_SusNV_D1_v1_rr1.wav", "D2", 0),
           (VSCO, "Strings/Solo Contrabass/SusNV/BKCtbss_SusNV_D1_v3_rr1.wav", "D2", 1),
           (VSCO, "Strings/Solo Contrabass/SusNV/BKCtbss_SusNV_A#0_v3_rr1.wav", "Bb1", 1),
           (VSCO, "Strings/Solo Contrabass/SusNV/BKCtbss_SusNV_C1_v3_rr1.wav", "C2", 1),
           (VSCO, "Strings/Solo Contrabass/SusNV/BKCtbss_SusNV_A1_v1_rr1.wav", "A2", 0),
           (VSCO, "Strings/Solo Contrabass/SusNV/BKCtbss_SusNV_A1_v3_rr1.wav", "A2", 1)])

INSTRUMENTS["vc_spic"] = dict(
    label="Cello section, spiccato", kind="short", env_ms=7, anchor=0.55, max_lead=0.05,
    gain=-18.0, pan=0.20, width=0.8, send=-10.0, layer_split=[0.6], sigma_ms=4.0,
    eq=[("hp", 70), ("peak", 2400, -5.0, 0.7), ("hs", 7000, 2.0)],
    zones=_zones(VSCO, "Strings/Cello Section/spic", "spic_{n}_{v}_{r}.wav",
                 [("G1", "G2"), ("B1", "B2"), ("D2", "D3"), ("F2", "F3"), ("A2", "A3"), ("C3", "C4"), ("E3", "E4")],
                 ["v1", "v2"], ["RR1", "RR2"]))

INSTRUMENTS["vc_sus"] = dict(
    label="Cello section, sustain (vibrato)", kind="sus", env_ms=20,
    gain=-22.0, pan=0.12, width=0.9, send=-9.0, layer_split=[0.5], attack=0.03, release=0.5,
    eq=[("hp", 70), ("peak", 2500, -4.0, 0.7)],
    zones=[(VSCO, "Strings/Cello Section/susvib/susvib_%s_1.wav" % f, r, l) for f, r, l in [
        ("D2_v1", "D3", 0), ("D2_v3", "D3", 1), ("A2_v1", "A3", 0), ("A2_v3", "A3", 1),
        ("F2_v1", "F3", 0), ("F2_v3", "F3", 1), ("B1_v1", "B2", 0), ("C3_v1", "C4", 0), ("E3_v1", "E4", 0)]])

INSTRUMENTS["vc_trem"] = dict(
    label="Cello section, tremolo", kind="sus", env_ms=20,
    gain=-20.5, pan=0.18, width=0.9, send=-8.0, layer_split=[0.5], attack=0.08, release=0.25,
    eq=[("hp", 80), ("peak", 2500, -5.0, 0.7)],
    zones=[(VSCO, "Strings/Cello Section/trem/trem_%s_1.wav" % f, r, l) for f, r, l in [
        ("D2_v1", "D3", 0), ("D2_v2", "D3", 1), ("A2_v1", "A3", 0), ("A2_v2", "A3", 1),
        ("E3_v1", "E4", 0), ("E3_v2", "E4", 1)]])

INSTRUMENTS["vn_trem"] = dict(
    label="Violin section, tremolo", kind="sus", env_ms=20,
    gain=-25.5, pan=-0.35, width=0.9, send=-6.0, layer_split=[], attack=0.15, release=0.25,
    eq=[("hp", 250), ("peak", 2500, -6.0, 0.7)],
    zones=[(VSCO, "Strings/Violin Section/Trem/VlnEns_Trem_A3_v1.wav", "A4", 0),
           (VSCO, "Strings/Violin Section/Trem/VlnEns_Trem_E4_v1.wav", "E5", 0),
           (VSCO, "Strings/Violin Section/Trem/VlnEns_Trem_D5_v1.wav", "D6", 0)])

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
    gain=-19.5, pan=0.18, width=0.7, send=-7.0, layer_split=[0.7], sigma_ms=2.0,
    release=2.5, eq=[("hp", 150), ("peak", 2000, -6.0, 0.6), ("hs", 3500, -4.0)],
    zones=[(VCSL, "Idiophones/Struck Idiophones/Tubular Bells 2/TB_hit_%s.wav" % f, r, l) for f, r, l in [
        ("D4_v2_1", "D4", 0), ("D4_v4_2", "D4", 1), ("A4_v2_1", "A4", 0), ("A4_v4_1", "A4", 1),
        ("D5_v2_2", "D5", 0), ("F4_v2_2", "F4", 0)]])

INSTRUMENTS["harp"] = dict(
    label="Concert harp", kind="perc", env_ms=2,
    gain=-18.0, pan=-0.38, width=0.6, send=-8.0, layer_split=[], sigma_ms=4.0,
    release=1.2, eq=[("hp", 50), ("ls", 110, -3.0), ("peak", 2500, -3.0, 0.7), ("hs", 7000, 3.0)],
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
           for f, r in [("E3", "E4"), ("G3", "G4"), ("D4", "D5"), ("A4", "A5"), ("E5", "E6")]])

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

    def sub(self, beat, level, pitch="D1"):
        """Mixing tool, not an instrument: short sine under a drum hit, settling on `pitch`."""
        self.events.append(dict(inst="_sub", beat=float(beat), vel=float(level), freq=hz(pitch)))


def build_score():
    s = Score()
    T = dict(tight=True)          # picture accents sit exactly on the grid
    ramp = lambda a, b, n: [a + (b - a) * i / max(1, n - 1) for i in range(n)]
    ACC = (0, 3, 6, 8, 11, 14)    # the 3+3+2 accents inside a bar of sixteenths

    def hit(b, lv, timp=(), bells=(), harp=(), big=0.0, lo=0.0, gong=0.0, sub=0.0, subp="D1"):
        """What is struck on a picture accent.  `lv` scales the bass drum and the pitched hits.
        Under a loud sound effect (SFX_S) a hit is given no bells and only the harp's low
        strings: weight below the effect, nothing bright on top of it."""
        s.note("bd", b, vel=min(0.98, 0.50 + 0.44 * lv), **T)
        if big:
            s.note("bd_big", b, vel=big, **T)
        if lo:
            s.note("drum_lo", b, vel=lo, **T)
        for i, p in enumerate(timp):
            s.note("timp", b, p, dur=(3 - i) if big >= 0.9 else 1.5, vel=min(1.0, lv * (0.92, 0.74, 0.66)[i]), **T)
        if sub:
            s.sub(b, sub, subp)
        if gong:
            s.note("gong", b, "D3", dur=6, vel=gong, **T)
        for i, p in enumerate(bells):
            s.note("bells", b, p, dur=4, vel=min(1.0, lv * (0.86, 0.68, 0.56)[i]), **T)
        for i, p in enumerate(harp):
            s.note("harp", b + 0.04 * i, p, dur=4, vel=min(1.0, lv * (0.94, 0.84, 0.74, 0.68)[i]), **T)

    def stab(b, bass, chord, v, d=0.5):
        """The strings' share of a blow: one short stroke, basses and cellos together."""
        s.note("cb_spic", b, bass, d, v, **T)
        for i, p in enumerate(chord):
            s.note("vc_spic", b, p, d, v * (1.0, 0.94, 0.88, 0.82)[i], **T)

    def riff(bar, acc, ghost, va, vg, up=None, frm=0, upto=16, vu=0.74):
        """The motor of the fights, a bar of cello sixteenths: six accents on the 3+3+2 grid
        over a ghosted pedal.  `up` doubles chosen accents an octave higher (None leaves that
        one out); `frm` and `upto` play part of the bar (after a blow, before a stop, or the
        half of a bar that belongs to one chord)."""
        for i in range(frm, upto):
            b = bar + i * 0.25
            if i in ACC:
                k = ACC.index(i)
                s.note("vc_spic", b, acc[k], 0.5, va if i in (0, 8) else va * 0.95)
                if up and up[k]:
                    s.note("vc_spic", b, up[k], 0.5, va * vu, pan=-0.3)
            else:
                s.note("vc_spic", b, ghost, 0.25, vg if i % 2 else vg * 0.9)

    def bass8(bar, pitch, va, vg, frm=0, upto=8):
        """The other half of the motor: contrabass eighths, accented 3+3+2."""
        for i in range(frm, upto):
            s.note("cb_spic", bar + i * 0.5, pitch, 0.5, va if i in (0, 3, 6) else vg)

    def blinks(bar, low, cb, highs, va, vh, vg):
        """The motor at its lightest (the second hero's): each low accent is answered a
        sixteenth later by a glint above it, cellos and harp together."""
        for i in range(16):
            b = bar + i * 0.25
            if i in ACC:
                s.note("vc_spic", b, low, 0.5, va)
                s.note("cb_spic", b, cb, 0.5, va * 0.95)
            elif i in highs:
                s.note("vc_spic", b, highs[i], 0.25, vh, pan=-0.3)
                s.note("harp", b, highs[i], 1.0, vh * 0.9)
            else:
                s.note("vc_spic", b, low, 0.25, vg)

    GROOVES = {
        1: dict(bd=[(2.5, 0.60)], lo=[(1.5, 0.56), (3, 0.60)], tom=[(0.75, 0.30), (2.25, 0.34)],
                fill=[(3.5, 0.42), (3.75, 0.50)]),
        3: dict(bd=[(2.5, 0.70)], lo=[(1, 0.66), (3, 0.70), (3.5, 0.60)],
                tom=[(0.5, 0.40), (2, 0.44), (2.75, 0.44)], fill=[(3.25, 0.50), (3.75, 0.58)]),
    }

    def groove(bar, kind, lv=1.0, fill=True):
        g = GROOVES[kind]                   # groove strokes are damped, so the bottom stays clear between accents
        for b, v in g["bd"]:
            s.note("bd", bar + b, dur=0.3, vel=min(1.0, v * lv))
        for b, v in g["lo"]:
            s.note("drum_lo", bar + b, dur=0.3, vel=min(1.0, v * lv))
        for b, v in g["tom"] + (g["fill"] if fill else []):
            s.note("tom", bar + b, dur=0.25, vel=min(1.0, v * lv))

    def rain(bar, figs, v0, v1, frm=1, upto=None):
        """The storm's rain: harp sixteenths from `bar`, one four-note figure to each half bar."""
        v = ramp(v0, v1, 8 * len(figs))
        for k in range(frm, len(v) if upto is None else upto):
            s.note("harp", bar + k * 0.25, figs[k // 8][k % 4], 1.0, v[k] * (1.0 if k % 4 == 0 else 0.84))

    def bolts(bar, notes):
        """The storm's bolts: a drum, a low bell and a flash of violins, off the beat.  Both
        storms strike in the same five places, 0.875 to 3.375 s after their cut."""
        places = [(1.75, 0.90), (3.5, 0.95), (4.75, 1.0), (5.5, 1.0), (6.75, 1.05)]
        for (off, lv), (tp, bell, top) in zip(places, notes):
            s.note("bd", bar + off, vel=0.70 * lv)
            s.note("timp", bar + off, tp, dur=1, vel=0.64 * lv)
            s.note("bells", bar + off, bell, dur=2, vel=0.46 * lv)
            s.note("vn_trem", bar + off, top, dur=0.4, vel=0.40 * lv, attack=0.01, release=0.3)

    R1 = ["D3", "F3", "E3", "D3", "A3", "G3"]          # the riff of the fights
    U1 = ["D4", "F4", "E4", "D4", None, "G4"]          # and its accents an octave up

    # ---- 0-4 s (bars 1-2): cold open, a dive out of the sky.  A hit on the very first
    #      sample, a one-octave fall in the cellos under a sliding tremolo, the BIG
    #      impact at 1.0 s (all weight, no metal); the pulse picks itself up out of it
    #      at once and the chase is on: the motor on a pedal D, whose last two accents
    #      (F, E) are where the riff will go, with the theme's three notes glinting
    #      once in the harp over it.
    hit(0, 0.90, timp=("D3",), bells=("D4", "A4"), harp=("D2", "D4", "A4"), big=0.62, lo=0.66)
    s.note("tom", 0, vel=0.62, **T)
    stab(0, "D2", ("D3", "A3"), 0.84)
    fall = ["D4", "C4", "Bb3", "A3", "G3", "F3", "E3", "C#3"]
    for i, (p, v) in enumerate(zip(fall, ramp(0.72, 0.92, 8))):
        s.note("vc_spic", i * 0.25, p, 0.25, v)
    s.note("vn_trem", 0, "G5", dur=1.85, vel=0.58, attack=0.03, release=0.10, bend=(0.0, -500.0),
           shape=[(0, 0.75), (1, 1.0)])
    s.note("vc_trem", 0, "A3", dur=1.85, vel=0.44, layer=1, attack=0.03, release=0.10,
           shape=[(0, 0.6), (1, 1.0)])
    for b, v in [(1.5, 0.50), (1.75, 0.64)]:
        s.note("tom", b, vel=v)
    s.note("timp", 1.5, "A2", dur=0.5, vel=0.50)

    hit(2, 1.0, timp=("D2", "D3"), harp=("D2", "A2"), big=0.95, gong=0.62, sub=0.90)
    stab(2, "D2", ("D3",), 0.90, 0.75)
    s.note("cb_sus", 2, "D2", dur=6.0, vel=0.70, shape=[(0, 1.0), (0.35, 0.72), (1, 0.8)])
    s.note("vc_sus", 2, "D3", dur=6.0, vel=0.52, layer=1, shape=[(0, 1.0), (0.3, 0.7), (1, 0.8)])
    s.note("vc_sus", 2, "A3", dur=6.0, vel=0.42, layer=0, pan=-0.3)
    for b, v in [(3, 0.46), (3.5, 0.56)]:
        s.note("cb_spic", b, "D2", 0.5, v)
    for i, v in enumerate(ramp(0.40, 0.60, 4)):
        s.note("vc_spic", 3 + i * 0.25, "D3", 0.25, v)
    s.note("drum_lo", 3, vel=0.44)
    s.note("tom", 3.5, vel=0.36)
    s.note("tom", 3.75, vel=0.44)
    s.note("bd", 4, vel=0.66)
    s.note("drum_lo", 4, vel=0.50)
    riff(4, ["D3", "D3", "D3", "D3", "F3", "E3"], "D3", 0.78, 0.48)
    bass8(4, "D2", 0.76, 0.52)
    for b, v in [(5.5, 0.50), (7, 0.54)]:
        s.note("drum_lo", b, vel=v)
    s.note("bd", 6.5, vel=0.50)
    for b, v in [(7.5, 0.40), (7.75, 0.50)]:
        s.note("tom", b, vel=v)
    for b, p, v in [(4, "D4", 0.50), (5, "E4", 0.48), (6, "F4", 0.54)]:
        s.note("harp", b, p, dur=3, vel=v)

    # ---- 4-10 s (bars 3-5): sword work, then the Riftblade.  A bar of the riff of
    #      the fights at full stride.  A stroke on Bb, and the climb: eight quick cuts
    #      (6.25-7.25 s), each a step higher and each with a drum under it, over Bb and
    #      then the dominant.  They stop, and only the tremolo is left, still swelling:
    #      a held breath.  The giant cut lands at 8.0 s, low, and is left to ring for
    #      two beats; then the riff picks up again into 10.
    hit(8, 0.86, timp=("D2",), bells=("D4",), harp=("D2",), big=0.62, lo=0.60)
    s.note("cb_sus", 8, "D2", dur=4.0, vel=0.58)
    s.note("vc_sus", 8, "D3", dur=4.0, vel=0.42, layer=0)
    s.note("vc_sus", 8, "A3", dur=4.0, vel=0.36, layer=0, pan=-0.3)
    riff(8, R1, "D3", 0.84, 0.52, up=U1)
    bass8(8, "D2", 0.80, 0.56)
    groove(8, 1, 1.05)
    s.note("bd", 12, vel=0.70)
    s.note("drum_lo", 12, vel=0.52)
    s.note("timp", 12, "Bb2", dur=1.5, vel=0.60)
    stab(12, "Bb1", ("D3", "F3"), 0.80)
    s.note("vc_spic", 12.25, "D3", 0.25, 0.46)
    climb = ["D3", "E3", "F3", "G3", "A3", "Bb3", "C#4", "E4"]
    for i, (p, v) in enumerate(zip(climb, ramp(0.62, 0.96, 8))):
        b = 12.5 + i * 0.25
        s.note("vc_spic", b, p, 0.25, v)
        s.note("tom", b, dur=0.25, vel=0.36 + 0.05 * i)
        if i % 2 == 0:
            s.note("cb_spic", b, "Bb1" if i < 4 else "A1", 0.5, 0.60 + 0.04 * i)
    s.note("cb_sus", 12, "Bb1", dur=2.0, vel=0.56)
    s.note("cb_sus", 14, "A1", dur=2.0, vel=0.72, shape=[(0, 0.7), (1, 1.0)], release=0.12)
    s.note("vc_trem", 13, "A3", dur=3.0, vel=0.72, layer=1, shape=[(0, 0.25), (1, 1.0)], release=0.10)
    s.note("vc_trem", 13, "E4", dur=3.0, vel=0.62, layer=1, shape=[(0, 0.25), (1, 1.0)], release=0.10, pan=-0.3)
    s.note("vn_trem", 13, "E5", dur=3.0, vel=0.60, shape=[(0, 0.2), (1, 1.0)], release=0.10)
    s.note("vn_trem", 14.5, "G5", dur=1.5, vel=0.46, shape=[(0, 0.3), (1, 1.0)], release=0.10)
    # the giant cut
    hit(16, 0.94, timp=("D2", "D3"), harp=("D2", "A2"), big=0.90, gong=0.62, sub=0.84)
    stab(16, "D2", ("D3", "A3", "D4"), 0.86, 0.75)
    ring = [(0, 1.0), (0.3, 0.72), (1, 0.5)]
    s.note("cb_sus", 16, "D2", dur=3.6, vel=0.70, shape=ring, release=0.3)
    s.note("vc_sus", 16, "D3", dur=3.6, vel=0.62, layer=1, shape=ring, release=0.3)
    s.note("vc_sus", 16, "A3", dur=3.6, vel=0.50, layer=1, shape=ring, release=0.3, pan=-0.3)
    s.note("vn_trem", 16, "A4", dur=3.0, vel=0.48, attack=0.02, release=0.8, shape=[(0, 1.0), (1, 0.3)])
    s.note("vc_spic", 17.5, "E3", 0.5, 0.56)
    riff(16, R1, "D3", 0.80, 0.48, frm=8)
    bass8(16, "D2", 0.76, 0.54, frm=4)
    s.note("drum_lo", 18, dur=0.3, vel=0.54)
    s.note("bd", 18.5, dur=0.3, vel=0.60)
    for b, v in [(19, 0.46), (19.5, 0.56), (19.75, 0.66)]:
        s.note("tom", b, vel=v)
    s.note("timp", 19.5, "A2", dur=1, vel=0.50)

    # ---- 10-16 s (bars 6-8): the lightning storm.  G minor, then the dominant.  The
    #      cellos give their sixteenths to the harp (rain) and shiver in tremolo, the
    #      basses keep the motor going in eighths, and the bolts fall off the beat
    #      (10.9-13.4 s); in the second bar the bows come back under the rain and it
    #      closes up to a breath.  The last great discharge at 14.0 s is a deceptive
    #      cadence on to a low Bb, with no metal on it, and a bar of sword work follows
    #      at once: the riff over Bb and C, on its way back to D.
    hit(20, 0.96, timp=("G2", "D3"), bells=("G4",), harp=("G2", "D4", "G4"), big=0.84, gong=0.54, sub=0.80, subp="G1")
    s.note("cb_spic", 20, "G1", 0.75, 0.88, **T)
    rain(20, [["D4", "G4", "Bb4", "G4"]] * 2 + [["C#4", "E4", "A4", "E4"], ["C#4", "E4", "G4", "A4"]], 0.52, 0.82, upto=31)
    bass8(20, "G1", 0.78, 0.54, frm=1)
    bass8(24, "A1", 0.82, 0.58)
    for j, (bar, bass, lo_, hi_) in enumerate([(20, "G1", "G3", "D4"), (24, "A1", "A3", "E4")]):
        d = 4.0 - 0.25 * j                    # the second bar stops a sixteenth short: a breath before the discharge
        end = 0.10 if j else 0.3
        vt = (0.52, 0.62)[j]
        s.note("cb_sus", bar, bass, dur=d, vel=(0.56, 0.64)[j], shape=[(0, 0.8), (1, 1.0)], release=end)
        s.note("vc_trem", bar, lo_, dur=d, vel=vt - 0.08, layer=0, attack=0.08, shape=[(0, 0.6), (1, 1.0)], release=end, pan=-0.3)
        s.note("vc_trem", bar, hi_, dur=d, vel=vt, layer=1, attack=0.08, shape=[(0, 0.6), (1, 1.0)], release=end, pan=0.3)
        s.note("drum_lo", bar + 1.5, vel=0.56)
        s.note("drum_lo", bar + 3, vel=0.60)
    for k, vv in enumerate(ramp(0.44, 0.92, 15)):
        p = ["A3", "C#4", "E4", "C#4" if k < 8 else "G4"][k % 4]
        s.note("vc_spic", 24 + k * 0.25, p, 0.25, vv * (1.0 if k % 4 == 0 else 0.80))
    s.note("vn_trem", 24, "E5", dur=3.75, vel=0.54, shape=[(0, 0.3), (1, 1.0)], release=0.10)
    s.note("vn_trem", 26, "G5", dur=1.75, vel=0.50, shape=[(0, 0.3), (1, 1.0)], release=0.10)
    s.note("bd_big", 24, vel=0.60)
    bolts(20, [("D3", "D4", "D6"), ("G2", "G4", "D6"), ("A2", "E4", "E6"), ("A2", "A4", "C#6"), ("A2", "E4", "E6")])
    for i, vv in enumerate(ramp(0.44, 0.84, 5)):
        s.note("tom", 26.5 + i * 0.25, vel=vv)
    for i, vv in enumerate(ramp(0.40, 0.80, 3)):
        s.note("timp", 27 + i * 0.25, "A2", dur=0.4, vel=vv)
    # the discharge, and the bar of sword work
    hit(28, 1.0, timp=("Bb2",), harp=("Bb2",), big=0.90, lo=0.66, gong=0.58, sub=0.84, subp="Bb1")
    stab(28, "Bb1", ("D3", "F3", "Bb3"), 0.92, 0.75)
    s.note("cb_sus", 28, "Bb1", dur=2.0, vel=0.64)
    s.note("cb_sus", 30, "C2", dur=2.0, vel=0.66, release=0.25)
    s.note("vc_sus", 28, "F3", dur=2.0, vel=0.60, layer=1)
    s.note("vc_sus", 30, "G3", dur=2.0, vel=0.62, layer=1, release=0.25)
    back = ["D3", "F3", "E3", "E3", "G3", "C4"]
    riff(28, back, "D3", 0.84, 0.52, frm=1, upto=8)
    riff(28, back, "E3", 0.86, 0.54, up=[None, None, None, "E4", "G4", None], frm=8)
    bass8(28, "Bb1", 0.80, 0.58, frm=1, upto=4)
    bass8(28, "C2", 0.82, 0.60, frm=4)
    groove(28, 1, 1.05)

    # ---- 16-22 s (bars 9-11): the black hole.  A low stroke on the cut and then no
    #      accent at all, only a pull that grows: no metal, a tritone in the cellos,
    #      glass that sags flat, a bass that climbs a semitone a bar (D, Eb) and a
    #      pulse in the low strings that never stops and closes in, eighths and then
    #      sixteenths, over a heartbeat in the drum.  It goes off on E at 20.0 s, and
    #      that falls away for a bar while the pulse goes on under it.
    hit(32, 0.90, timp=("D2",), big=0.74, lo=0.62, gong=0.50, sub=0.70)
    stab(32, "D2", ("D3",), 0.86, 0.75)
    for j, (bar, bass, lo_, hi_, gl) in enumerate([(32, "D2", "D3", "Ab3", "Ab5"), (36, "Eb2", "Eb3", "A3", "A5")]):
        lv = 0.62 + 0.14 * j
        end = 0.12 if j else 0.25
        s.note("cb_sus", bar, bass, dur=4.0, vel=lv, shape=[(0, 0.8), (1, 1.0)], release=0.12 if j else 0.2)
        s.note("vc_trem", bar, lo_, dur=4.0, vel=lv - 0.06, layer=j, shape=[(0, 0.5), (1, 1.0)], attack=0.12, release=end)
        s.note("vc_trem", bar, hi_, dur=4.0, vel=lv - 0.12, layer=0, shape=[(0, 0.5), (1, 1.0)], attack=0.12, pan=-0.3,
               release=end)
        s.note("glass", bar + 0.5, gl, dur=3.3, vel=0.50 + 0.04 * j, bend=(0.0, -130.0), pan=0.3 - 0.3 * j)
    s.note("vn_trem", 32, "D6", dur=8.0, vel=0.44, attack=1.0, bend=(0.0, -100.0), shape=[(0, 0.4), (1, 1.0)], release=0.12)
    for i in range(1, 8):
        vv = (0.42 if i % 2 else 0.56) + 0.015 * i
        s.note("cb_spic", 32 + i * 0.5, "D2", 0.5, vv)
        s.note("vc_spic", 32 + i * 0.5, "D3", 0.5, vv - 0.10)
    for i, vv in enumerate(ramp(0.50, 0.94, 16)):
        s.note("vc_spic", 36 + i * 0.25, "Eb3", 0.25, vv * (1.0 if i % 4 == 0 else 0.86))
        if i % 2 == 0:
            s.note("cb_spic", 36 + i * 0.25, "Eb2", 0.5, 0.60 + 0.02 * i + (0.08 if i % 4 == 0 else 0.0))
    for b, vv in [(33, 0.46), (33.5, 0.34), (35, 0.50), (35.5, 0.36), (36, 0.56), (36.5, 0.40), (37, 0.60), (37.5, 0.44),
                  (38, 0.64), (38.5, 0.48), (39, 0.68), (39.5, 0.54)]:
        s.note("drum_lo", b, vel=vv)
    for i, vv in enumerate(ramp(0.34, 0.82, 8)):
        s.note("timp", 38 + i * 0.25, "E2", dur=0.4, vel=vv)
    for i, vv in enumerate(ramp(0.50, 0.84, 4)):
        s.note("tom", 39 + i * 0.25, vel=vv)
    # it goes off, and falls away
    hit(40, 1.0, timp=("E2",), big=0.88, lo=0.68, gong=0.62, sub=0.88, subp="E1")
    stab(40, "E2", ("E3", "Bb3"), 0.90, 0.75)
    away = [(0, 1.0), (0.35, 0.6), (1, 0.3)]
    s.note("cb_sus", 40, "E2", dur=4.0, vel=0.74, shape=away, release=0.3)
    s.note("vc_trem", 40, "E3", dur=4.0, vel=0.56, layer=1, attack=0.03, shape=away, release=0.3)
    s.note("vc_trem", 40, "Bb3", dur=4.0, vel=0.46, layer=0, attack=0.03, shape=away, release=0.3, pan=-0.3)
    s.note("vn_trem", 40, "E6", dur=4.0, vel=0.44, attack=0.03, bend=(0.0, -300.0), shape=away, release=0.3)
    s.note("glass", 40.5, "Bb5", dur=3.3, vel=0.50, bend=(0.0, -200.0))
    for i, vv in enumerate(ramp(0.72, 0.56, 6)):
        s.note("cb_spic", 41 + i * 0.5, "E2", 0.5, vv)
        s.note("vc_spic", 41 + i * 0.5, "E3", 0.5, vv - 0.10)
    for b, vv in [(41, 0.50), (42, 0.46), (43, 0.46)]:
        s.note("drum_lo", b, dur=0.3, vel=vv)
    s.note("tom", 43.5, vel=0.40)
    s.note("tom", 43.75, vel=0.50)

    # ---- 22-26 s (bars 12-13): the ground splits (the second hero).  The bass has
    #      climbed on to F: a dry stroke on the cut, the slam at 22.5 s (low: big drum,
    #      timpani, gong, the harp's bottom strings), and the riff at its heaviest for
    #      the sword blows; then G minor and C7, which wants the F of the meadow, with
    #      a roll into 26.
    hit(44, 0.84, lo=0.60)
    stab(44, "F2", ("F3", "A3", "D4"), 0.86)
    hit(45, 1.0, timp=("F2", "D3"), harp=("F2", "A2"), big=0.92, lo=0.68, gong=0.54, sub=0.86, subp="F1")
    stab(45, "F2", ("F3", "A3", "D4"), 0.92, 0.75)
    s.note("cb_sus", 45, "F2", dur=3.0, vel=0.68)
    s.note("vc_sus", 45, "A3", dur=3.0, vel=0.62, layer=1)
    s.note("vc_sus", 45, "F3", dur=3.0, vel=0.54, layer=1, pan=-0.3)
    s.note("vn_trem", 45, "D5", dur=3.0, vel=0.50)
    s.note("vn_trem", 45, "F5", dur=3.0, vel=0.46)
    riff(44, ["F3", "A3", "G3", "F3", "D4", "C4"], "F3", 0.88, 0.56, up=["F4", None, "G4", "F4", None, None], frm=6)
    bass8(44, "F2", 0.86, 0.62, frm=3)
    for b, vv in [(46, 0.44), (46.75, 0.44), (47.25, 0.50), (47.75, 0.58)]:
        s.note("tom", b, dur=0.25, vel=vv)
    s.note("bd", 46.5, dur=0.3, vel=0.70)
    for b, vv in [(47, 0.70), (47.5, 0.60)]:
        s.note("drum_lo", b, dur=0.3, vel=vv)
    s.note("bd", 48, vel=0.84)
    s.note("bd_big", 48, vel=0.62)
    s.note("drum_lo", 48, vel=0.66)
    s.note("timp", 48, "G2", dur=2, vel=0.74)
    s.note("bd", 50, vel=0.86)
    s.note("drum_lo", 50, vel=0.70)
    s.note("cb_sus", 48, "G2", dur=2.0, vel=0.70)
    s.note("cb_sus", 50, "C2", dur=2.0, vel=0.74, shape=[(0, 0.8), (1, 1.0)], release=0.12)
    for i, vv in enumerate(ramp(0.74, 0.96, 16)):
        half = i // 8
        acc = {0: ("G3", "G3"), 3: ("Bb3", "Bb3"), 6: ("D4", "E4")}.get(i % 8)
        if acc:
            s.note("vc_spic", 48 + i * 0.25, acc[half], 0.5, vv)
            s.note("vc_spic", 48 + i * 0.25, ("G2", "C3")[half], 0.5, vv * 0.8, pan=-0.3)
        else:
            s.note("vc_spic", 48 + i * 0.25, "G3", 0.25, vv * 0.66)
    for i in range(8):
        s.note("cb_spic", 48 + i * 0.5, "G2" if i < 4 else "C2", 0.5, 0.78 + 0.02 * i)
    s.note("vc_trem", 48, "Bb3", dur=2.0, vel=0.56, layer=1, release=0.1)
    s.note("vc_trem", 50, "Bb3", dur=2.0, vel=0.64, layer=1, shape=[(0, 0.6), (1, 1.0)], release=0.1)
    s.note("vc_trem", 50, "E4", dur=2.0, vel=0.60, layer=1, shape=[(0, 0.6), (1, 1.0)], release=0.1, pan=-0.3)
    s.note("vn_trem", 48, "D5", dur=2.0, vel=0.52, release=0.1)
    s.note("vn_trem", 50, "E5", dur=2.0, vel=0.58, shape=[(0, 0.6), (1, 1.0)], release=0.1)
    s.note("vn_trem", 50, "G5", dur=2.0, vel=0.54, shape=[(0, 0.6), (1, 1.0)], release=0.1)
    for b, vv in [(49, 0.50), (49.5, 0.56)]:
        s.note("tom", b, vel=vv)
    for i, vv in enumerate(ramp(0.40, 0.80, 8)):
        s.note("timp", 50 + i * 0.25, "C3", dur=0.4, vel=vv)
    for i, vv in enumerate(ramp(0.50, 0.80, 4)):
        s.note("tom", 51 + i * 0.25, vel=vv)

    # ---- 26-30 s (bars 14-15): breather, the glowing meadow.  The roll lands on a
    #      soft gong and everything stops: no drums, no ostinato.  The theme (D E F,
    #      then E C D) in the cellos over a harp in quarters, F - Dm - A, and a swell
    #      on the dominant into 30.
    s.note("harp", 52, "F2", dur=4, vel=0.62, **T)
    s.note("bells", 52, "F4", dur=4, vel=0.30, **T)
    s.note("gong", 52, "C3", dur=6, vel=0.40, **T)
    s.note("cb_sus", 52, "F2", dur=4.0, vel=0.42, layer=0, attack=0.25)
    s.note("cb_sus", 56, "D2", dur=2.0, vel=0.42, layer=0, attack=0.2, lead=0.1)
    s.note("cb_sus", 58, "A2", dur=2.0, vel=0.60, layer=0, attack=0.2, lead=0.1, shape=[(0, 0.7), (1, 1.0)], release=0.2)
    for b, d, ps in [(52, 4, ("F3", "A3")), (56, 2, ("D3", "F3")), (58, 2, ("A3", "C#4"))]:
        for k, p in enumerate(ps):
            s.note("vc_sus", b, p, dur=d, vel=0.30, layer=0, attack=0.3, lead=0.12, release=0.7, pan=-0.45 + 0.25 * k)
    for b, p, d in [(52, "D4", 1.5), (53.5, "E4", 0.5), (54, "F4", 2.0), (56, "E4", 1.0), (57, "C4", 0.5), (57.5, "D4", 0.5)]:
        s.note("vc_sus", b, p, dur=d, vel=0.68, layer=0, attack=0.07, lead=0.04, release=0.45, pan=0.1)
    s.note("vc_sus", 58, "E4", dur=2.0, vel=0.72, layer=0, attack=0.07, lead=0.04, release=0.2, pan=0.1,
           shape=[(0, 0.8), (1, 1.2)])
    for b, p, v in [(53, "C4", 0.40), (54, "A4", 0.44), (55, "F4", 0.38), (55.5, "C4", 0.32),
                    (56, "D2", 0.56), (57, "A4", 0.42), (57.5, "F4", 0.38),
                    (58, "A2", 0.58), (58.5, "C#4", 0.50), (58.75, "E4", 0.52), (59, "A4", 0.56), (59.25, "C#4", 0.58),
                    (59.5, "E4", 0.62), (59.75, "A4", 0.66)]:
        s.note("harp", b, p, dur=3, vel=v)
    s.note("vibes", 52, "A5", dur=7.0, vel=0.40, pan=0.3)
    s.note("vibes", 54, "C6", dur=4.0, vel=0.32, pan=-0.3)
    s.note("vibes", 56, "D5", dur=3.5, vel=0.40, pan=-0.2)
    s.note("vc_trem", 56, "D4", dur=2.0, vel=0.36, layer=0, attack=0.3, shape=[(0, 0.2), (1, 1.0)], release=0.4, pan=-0.3)
    s.note("vn_trem", 56, "D5", dur=2.0, vel=0.30, attack=0.3, shape=[(0, 0.2), (1, 1.0)], release=0.4)
    s.note("vc_trem", 58, "A3", dur=2.0, vel=0.60, layer=0, shape=[(0, 0.4), (1, 1.0)], release=0.12)
    s.note("vc_trem", 58, "E4", dur=2.0, vel=0.52, layer=0, shape=[(0, 0.4), (1, 1.0)], release=0.12, pan=-0.3)
    s.note("vn_trem", 58, "C#5", dur=2.0, vel=0.52, shape=[(0, 0.35), (1, 1.0)], release=0.12)

    # ---- 30-36 s (bars 16-18): the fire tornado.  Triplets start to turn (D) and the
    #      bass lurches against them; a second voice joins a third above as the bass
    #      falls to Bb, and at 34.0 s it bursts, low, on a diminished D7 over F# that
    #      wants G; that chord is left to unwind for a bar.
    hit(60, 0.96, timp=("D2", "D3"), bells=("D4",), harp=("D2", "A2"), big=0.84, gong=0.52, sub=0.76)
    s.note("cb_spic", 60, "D2", 0.75, 0.88, **T)
    turn = [["D3", "F3", "A3", "D4", "A3", "F3"], ["D3", "F3", "Bb3", "D4", "Bb3", "F3"]]
    over = [None, ["F3", "Bb3", "D4", "F4", "D4", "Bb3"]]
    v = ramp(0.62, 0.96, 24)
    for k in range(24):
        b = 60 + k / 3.0
        a = 1.0 if k % 6 == 0 else (0.92 if k % 3 == 0 else 0.80)
        s.note("vc_spic", b, turn[k // 12][k % 6], 1 / 3.0, v[k] * a)
        if over[k // 12]:
            s.note("vc_spic", b, over[k // 12][k % 6], 1 / 3.0, v[k] * a * 0.78, pan=-0.3)
    for j, (bar, bass, lo_, hi_) in enumerate([(60, "D2", "D3", "A3"), (64, "Bb1", "D3", "Bb3")]):
        lv = 1.0 + 0.08 * j
        end = 0.12 if j else 0.3
        s.note("cb_sus", bar, bass, dur=4.0, vel=0.64 + 0.05 * j, shape=[(0, 0.85), (1, 1.0)], release=end)
        s.note("vc_trem", bar, lo_, dur=4.0, vel=0.56 + 0.08 * j, layer=1, attack=0.1, shape=[(0, 0.7), (1, 1.0)], release=end)
        s.note("vc_trem", bar, hi_, dur=4.0, vel=0.40 + 0.06 * j, layer=0, attack=0.15, release=end, pan=-0.3)
        for b, vv in [(1.5, 0.72), (2.5, 0.76), (3.5, 0.70)]:
            s.note("cb_spic", bar + b, bass, 0.5, vv * lv)
        s.note("drum_lo", bar + 1.5, vel=0.62 * lv)
        s.note("bd", bar + 2.5, vel=0.68 * lv)
    for i, vv in enumerate((0.40, 0.48, 0.58)):
        s.note("tom", 63 + i / 3.0, vel=vv)
    s.note("bd_big", 64, vel=0.70)
    s.note("drum_lo", 64, vel=0.60)
    s.note("timp", 64, "Bb2", dur=2, vel=0.70)
    s.note("cb_spic", 64, "Bb1", 0.75, 0.86)
    s.note("vn_trem", 64, "D5", dur=4.0, vel=0.50, shape=[(0, 0.25), (1, 1.0)], release=0.12)
    s.note("vn_trem", 64, "F5", dur=4.0, vel=0.46, shape=[(0, 0.25), (1, 1.0)], release=0.12)
    for i, vv in enumerate(ramp(0.36, 0.80, 6)):
        s.note("timp", 66 + i / 3.0, "D2", dur=0.4, vel=vv)
        s.note("tom", 66 + i / 3.0, vel=vv * 0.9)
    # the burst, and a bar to settle
    hit(68, 0.94, timp=("D2", "D3"), harp=("D2", "A2"), big=0.86, gong=0.58, sub=0.80)
    stab(68, "F#2", ("F#3", "C4", "Eb4"), 0.78, 0.75)
    unwind = [(0, 1.0), (0.4, 0.6), (1, 0.34)]
    s.note("cb_sus", 68, "F#2", dur=4.0, vel=0.70, shape=unwind, release=0.3)
    s.note("vc_trem", 68, "D3", dur=4.0, vel=0.50, layer=1, attack=0.03, shape=unwind, release=0.3)
    s.note("vc_trem", 68, "C4", dur=4.0, vel=0.42, layer=0, attack=0.03, shape=unwind, release=0.3, pan=-0.3)
    s.note("vn_trem", 68, "Eb5", dur=4.0, vel=0.44, attack=0.03, shape=unwind, release=0.3)
    s.note("vn_trem", 68, "C5", dur=4.0, vel=0.40, attack=0.03, shape=unwind, release=0.3)
    last = ["F#3", "A3", "C4", "Eb4", "C4", "A3"]
    for k, vv in enumerate(ramp(0.80, 0.50, 11)):
        s.note("vc_spic", 68 + (k + 1) / 3.0, last[(k + 1) % 6], 1 / 3.0, vv)
    for b, vv in [(69.5, 0.64), (70.5, 0.58), (71.5, 0.54)]:
        s.note("cb_spic", b, "F#2", 0.5, vv)
    for b, vv in [(70, 0.48), (71, 0.44)]:
        s.note("drum_lo", b, dur=0.3, vel=vv)
    s.note("tom", 71.5, vel=0.40)
    s.note("tom", 71.75, vel=0.50)

    # ---- 36-40 s (bars 19-20): the second hero, sword work only.  The G that chord
    #      wanted, and the motor at its lightest: each accent of the cellos and basses
    #      is answered a sixteenth later by a glint in the harp, and the glints spell
    #      the theme (D E F, then E C D) over G minor and C.  No big drum, no gong:
    #      a light stroke on the cut and three rising blows on the toms to each bar.
    hit(72, 0.72, timp=("G2",), harp=("G2", "D4"), lo=0.54)
    s.note("glock", 72, "G6", dur=2, vel=0.36, **T)
    s.note("cb_sus", 72, "G2", dur=4.0, vel=0.46)
    s.note("cb_sus", 76, "C2", dur=4.0, vel=0.50, release=0.2)
    s.note("vn_trem", 72, "D5", dur=4.0, vel=0.42, attack=0.05, release=0.2)
    s.note("vn_trem", 76, "E5", dur=4.0, vel=0.46, attack=0.05, release=0.2, shape=[(0, 0.8), (1, 1.1)])
    blinks(72, "G3", "G2", {1: "D4", 4: "E4", 7: "F4", 9: "D4", 12: "G4", 15: "F4"}, 0.80, 0.70, 0.46)
    blinks(76, "G3", "C2", {1: "E4", 4: "C4", 7: "D4", 9: "E4", 12: "G4", 15: "E4"}, 0.82, 0.72, 0.48)
    s.note("bd", 76, vel=0.62)
    s.note("timp", 76, "C3", dur=1.5, vel=0.48)
    for bar in (72, 76):
        s.note("drum_lo", bar + 1.5, dur=0.3, vel=0.48)
        for b, vv in [(2, 0.42), (2.75, 0.48), (3.5, 0.56)]:
            s.note("tom", bar + b, dur=0.25, vel=vv)
    s.note("tom", 79.75, dur=0.25, vel=0.60)

    # ---- 40-44 s (bars 21-22): the second hero's dive.  The dominant.  A stroke on
    #      the cut and she leaps: the cellos run up two octaves.  Then she hangs in the
    #      air, the ground gone from under the tremolo, and fire falls in the harp.
    #      The impact at 42.0 s is the cadence, low on D; the smoke is that chord
    #      thinning over a pulse that slows and stops.
    hit(80, 0.80, timp=("A2",), harp=("A2", "E4", "A4"), lo=0.58)
    stab(80, "A1", ("A3", "E4"), 0.84)
    s.note("cb_sus", 80, "A1", dur=2.0, vel=0.62, shape=[(0, 0.8), (1, 1.0)], release=0.15)
    for i, (p, v) in enumerate(zip(["C#3", "E3", "G3", "A3", "C#4", "E4", "G4"], ramp(0.60, 0.92, 7))):
        s.note("vc_spic", 80.25 + i * 0.25, p, 0.25, v)
    for b, v in [(80.5, 0.60), (81, 0.66), (81.5, 0.72)]:
        s.note("cb_spic", b, "A1", 0.5, v)
    for i, v in enumerate(ramp(0.38, 0.62, 4)):
        s.note("tom", 81 + i * 0.25, dur=0.25, vel=v)
    s.note("vc_trem", 80, "A3", dur=3.75, vel=0.60, layer=1, shape=[(0, 0.3), (1, 1.0)], release=0.10)
    s.note("vc_trem", 80, "E4", dur=3.75, vel=0.54, layer=1, shape=[(0, 0.3), (1, 1.0)], release=0.10, pan=-0.3)
    s.note("vn_trem", 80, "E5", dur=3.75, vel=0.54, shape=[(0, 0.3), (1, 1.0)], release=0.10)
    s.note("vn_trem", 82, "G5", dur=1.75, vel=0.48, shape=[(0, 0.4), (1, 1.0)], release=0.10)
    for i, (p, v) in enumerate(zip(["A4", "G4", "E4", "C#4", "G4", "E4", "C#4"], ramp(0.70, 0.52, 7))):
        s.note("harp", 82 + i * 0.25, p, 1.0, v)
    for b, p in [(82, "A6"), (82.75, "G6"), (83.5, "E6")]:
        s.note("glock", b, p, dur=2, vel=0.30)
    # the impact, then smoke
    hit(84, 0.96, timp=("D2", "D3"), harp=("D2", "A2"), big=0.92, lo=0.68, gong=0.62, sub=0.88)
    stab(84, "D2", ("D3", "A3"), 0.90, 0.75)
    smoke = [(0, 1.0), (0.3, 0.75), (1, 0.6)]
    s.note("cb_sus", 84, "D2", dur=4.0, vel=0.80, shape=smoke, release=0.6)
    s.note("vc_sus", 84, "D3", dur=4.0, vel=0.64, layer=1, shape=smoke, release=0.6)
    s.note("vc_sus", 84, "A3", dur=4.0, vel=0.54, layer=0, shape=smoke, release=0.6, pan=-0.3)
    s.note("vn_trem", 84, "A4", dur=3.5, vel=0.40, attack=0.02, release=1.0, shape=[(0, 1.0), (1, 0.2)])
    for b, v in [(85, 0.66), (85.5, 0.50), (86, 0.60), (86.5, 0.44), (87, 0.52)]:
        s.note("cb_spic", b, "D2", 0.5, v)
    for b, v in [(85, 0.46), (86, 0.42)]:
        s.note("drum_lo", b, dur=0.3, vel=v)

    # ---- 44-48 s (bars 23-24): breather, the rock bridge among the stars.  The tune
    #      lifted into D major with a raised fourth (D E F#, then A G# A B): the harp
    #      leads and the cellos sing along a sixth below; glass and bowed metal round
    #      it, and it climbs into 48.
    for i, (p, vv) in enumerate([("D2", 0.62), ("A2", 0.52), ("D4", 0.52), ("F#4", 0.50), ("A4", 0.52)]):
        s.note("harp", 88 + 0.09 * i, p, dur=5, vel=vv, tight=True)
    s.note("gong", 88, "D3", dur=6, vel=0.40, **T)
    s.note("bells", 88, "D5", dur=5, vel=0.32, **T)
    s.note("glock", 88, "D7", dur=2, vel=0.42, **T)
    s.note("cb_sus", 88, "D2", dur=4.0, vel=0.38, layer=0, attack=0.25)
    s.note("cb_sus", 92, "A2", dur=4.0, vel=0.50, layer=0, attack=0.2, lead=0.1, shape=[(0, 0.6), (1, 1.0)], release=0.15)
    s.note("vc_sus", 88, "D3", dur=4.0, vel=0.30, layer=0, attack=0.3, lead=0.12, release=0.7, pan=-0.4)
    s.note("vc_sus", 92, "E3", dur=4.0, vel=0.36, layer=0, attack=0.3, lead=0.12, release=0.15, pan=-0.4,
           shape=[(0, 0.6), (1, 1.2)])
    for b, p, d in [(88, "F#3", 1.5), (89.5, "G#3", 0.5), (90, "A3", 2.0), (92, "C#4", 1.5), (93.5, "B3", 0.5),
                    (94, "C#4", 1.0)]:
        s.note("vc_sus", b, p, dur=d, vel=0.60, layer=0, attack=0.07, lead=0.04, release=0.45, pan=0.1)
    s.note("vc_sus", 95, "D4", dur=1.0, vel=0.66, layer=0, attack=0.07, lead=0.04, release=0.15, pan=0.1,
           shape=[(0, 0.8), (1, 1.25)])
    for b, p, v in [(89.5, "E4", 0.62), (90, "F#4", 0.70), (91, "A2", 0.36), (91.5, "D4", 0.32),
                    (92, "A4", 0.72), (92, "A2", 0.50), (93.5, "G#4", 0.62), (94, "A4", 0.74), (95, "B4", 0.80),
                    (95.5, "E4", 0.50), (95.75, "A4", 0.56)]:
        s.note("harp", b, p, dur=3, vel=v)
    s.note("vibes", 88, "A5", dur=7.0, vel=0.40, pan=0.3)
    s.note("vibes", 90, "F#4", dur=3.0, vel=0.46, pan=-0.2)
    s.note("glass", 88, "F#5", dur=7.0, vel=0.42, pan=-0.3)
    s.note("glass", 90, "A5", dur=5.0, vel=0.36, pan=0.3)
    s.note("glock", 92, "A6", dur=2, vel=0.34)
    s.note("vn_trem", 88, "F#5", dur=4.0, vel=0.30, attack=0.6, release=0.6)
    s.note("vn_trem", 92, "A4", dur=4.0, vel=0.46, shape=[(0, 0.2), (1, 1.0)], release=0.12)
    s.note("vn_trem", 92, "E5", dur=4.0, vel=0.46, shape=[(0, 0.2), (1, 1.0)], release=0.12)
    s.note("vc_trem", 92, "A3", dur=4.0, vel=0.52, layer=0, shape=[(0, 0.15), (1, 1.0)], release=0.12)
    s.note("vc_trem", 92, "E4", dur=4.0, vel=0.46, layer=0, shape=[(0, 0.15), (1, 1.0)], release=0.12, pan=-0.3)

    # ---- 48-56 s (bars 25-28): the finale.  Everything: the theme at last in full
    #      (D E F, E C D, F G A, G A Bb C) over Dm, Am - Bb, F and C, sung by the
    #      cellos, plucked by the harp and struck by the riff itself, whose accents
    #      land on it in two octaves; the violins answer.  After a bar of sword work
    #      the storm is called (50.25 s): the rain comes back in the harp over the
    #      riff, and the bolts fall where they fell before.  Its discharge at 54.0 s
    #      is the heaviest stroke so far, low on C; the theme climbs on over it to a
    #      short stop (55.75 s), a breath, and the last hit.
    hit(96, 0.94, timp=("D2", "D3"), bells=("D4", "D5"), harp=("D2", "A2", "D4"), big=0.84, lo=0.72, gong=0.56, sub=0.75)
    s.note("cb_sus", 96, "D2", dur=4.0, vel=0.68, release=0.45)
    riff(96, ["D3", "F3", "E3", "F3", "A3", "G3"], "D3", 0.92, 0.54, up=["D4", None, "E4", "F4", None, "G4"])
    bass8(96, "D2", 0.90, 0.66)
    groove(96, 3, 1.0)
    hit(100, 0.90, timp=("A2",), bells=("E4",), harp=("A2", "E4"), big=0.60, lo=0.70)
    s.note("cb_sus", 100, "A1", dur=2.0, vel=0.66, release=0.3)
    s.note("cb_sus", 102, "Bb1", dur=2.0, vel=0.68, release=0.45)
    called = ["E3", "A3", "C4", "D3", "Bb3", "A3"]
    riff(100, called, "E3", 0.92, 0.54, up=["E4", None, None, None, None, None], upto=8)
    riff(100, called, "D3", 0.92, 0.54, up=[None, None, None, "D4", None, None], frm=8)
    bass8(100, "A1", 0.90, 0.66, upto=4)
    bass8(100, "Bb1", 0.90, 0.66, frm=4)
    groove(100, 3, 1.03)
    hit(104, 0.92, timp=("F2", "C3"), bells=("F4",), harp=("F2", "C4", "F4"), big=0.64, lo=0.72)
    s.note("cb_sus", 104, "F2", dur=3.75, vel=0.70, release=0.10)
    riff(104, ["F3", "A3", "G3", "A3", "C4", "A3"], "F3", 0.94, 0.56, up=["F4", None, "G4", None, None, None], upto=15)
    bass8(104, "F2", 0.92, 0.68)
    groove(104, 3, 1.06, fill=False)
    rain(100, [["C4", "E4", "A4", "E4"], ["D4", "F4", "Bb4", "F4"], ["C4", "F4", "A4", "F4"], ["F4", "A4", "C5", "A4"]],
         0.50, 0.80, frm=2, upto=31)
    bolts(100, [("A2", "E4", "E6"), ("Bb2", "F4", "D6"), ("C3", "F4", "F6"), ("C3", "A4", "C6"), ("C3", "F4", "F6")])
    for i, vv in enumerate(ramp(0.44, 0.84, 5)):
        s.note("tom", 106.5 + i * 0.25, vel=vv)
    for i, vv in enumerate(ramp(0.40, 0.80, 3)):
        s.note("timp", 107 + i * 0.25, "C3", dur=0.4, vel=vv)
    # the discharge, and the stop
    hit(108, 1.0, timp=("C3", "G2"), big=0.95, lo=0.74, gong=0.64, sub=1.1, subp="C1")
    for p, vv in [("C3", 0.90), ("E3", 0.84)]:
        s.note("vc_spic", 108, p, 0.75, vv, **T)
    s.note("cb_sus", 108, "C2", dur=3.4, vel=0.78, release=0.15)
    riff(108, ["G3", "E3", "A3", "Bb3", "G3", "G3"], "E3", 0.94, 0.56, up=["G4", None, None, None, None, None], upto=12)
    bass8(108, "C2", 0.92, 0.68, upto=7)
    groove(108, 3, 1.08, fill=False)
    for p, vv in [("C4", 0.92), ("E4", 0.74)]:        # the theme's last step up, in the riff's place
        s.note("vc_spic", 111, p, 0.5, vv)
    theme = [(96, "D3", 1.5), (97.5, "E3", 0.5), (98, "F3", 2.0), (100, "E3", 1.5), (101.5, "C3", 0.5), (102, "D3", 2.0),
             (104, "F3", 1.5), (105.5, "G3", 0.5), (106, "A3", 2.0), (108, "G3", 1.5), (109.5, "A3", 0.5), (110, "Bb3", 1.0),
             (111, "C4", 0.5)]
    for b, p, d in theme:
        s.note("vc_sus", b, p, dur=d, vel=0.84, layer=1, attack=0.04, release=0.15 if b == 111 else 0.35)
        if b % 4:                                     # the notes on the bar lines are in the hits
            s.note("harp", b, p[:-1] + str(int(p[-1]) + 1), dur=d + 1, vel=0.84)
    for b, p, d in [(96, "F5", 2.0), (98, "E5", 2.0), (100, "C5", 2.0), (102, "D5", 2.0), (104, "C5", 4.0), (108, "E5", 2.0)]:
        s.note("vn_trem", b, p, dur=d, vel=0.80, attack=0.05, release=0.25)
    s.note("vn_trem", 110, "G5", dur=1.5, vel=0.82, attack=0.05, release=0.12, shape=[(0, 0.8), (1, 1.15)])
    for i, vv in enumerate(ramp(0.50, 0.88, 6)):      # the roll, then a breath
        s.note("tom", 110 + i * 0.25, vel=vv)
        s.note("timp", 110 + i * 0.25, "A2", dur=0.4, vel=vv * 0.9)
    for p, vv in [("E3", 0.94), ("Bb3", 0.94), ("C4", 0.90), ("E4", 0.80)]:
        s.note("vc_spic", 111.5, p, 0.4, vv)
    s.note("cb_spic", 111.5, "C2", 0.4, 0.94)
    s.note("bd", 111.5, vel=0.84)
    s.note("drum_lo", 111.5, vel=0.74)

    # ---- 56-60 s (bars 29-30): the last and biggest hit, an open fifth on D with
    #      all the weight of the piece under it and little metal on top; the strings
    #      lean into it (sforzando) and then hold.  Nothing new is struck after it:
    #      that chord rings on, thins and is gone by 59.6 s.
    s.note("bd_big", 112, vel=1.0, **T)
    s.note("bd", 112, vel=0.98, **T)
    s.note("drum_lo", 112, vel=0.86, **T)
    s.note("tom", 112, vel=0.70, **T)
    s.note("timp", 112, "D2", dur=4, vel=1.0, **T)
    s.note("timp", 112, "D3", dur=4, vel=0.82, **T)
    s.note("timp", 112, "A2", dur=4, vel=0.76, **T)
    s.sub(112, 1.6)
    s.note("gong", 112, "D3", dur=7, vel=0.90, **T)
    s.note("bells", 112, "D4", dur=5, vel=0.66, **T)
    s.note("bells", 112, "A4", dur=5, vel=0.50, **T)
    for i, (p, vv) in enumerate([("D2", 0.96), ("A2", 0.88), ("D4", 0.66)]):
        s.note("harp", 112 + 0.04 * i, p, dur=5, vel=vv, **T)
    s.note("cb_spic", 112, "D2", 0.75, 0.90, **T)
    for p, vv in [("D3", 0.80), ("A3", 0.72), ("D4", 0.68)]:
        s.note("vc_spic", 112, p, 0.75, vv, **T)
    fade = [(0, 1.0), (0.2, 0.8), (1, 0.36)]
    lean = [(0, 1.6), (0.08, 1.0)] + fade[1:]
    s.note("cb_sus", 112, "D2", dur=5.5, vel=1.0, release=1.5, shape=lean)
    s.note("vc_sus", 112, "D3", dur=5.5, vel=0.96, layer=1, release=1.5, shape=lean, attack=0.02)
    s.note("vc_sus", 112, "A3", dur=5.5, vel=0.88, layer=1, release=1.5, shape=lean, attack=0.02, pan=-0.3)
    s.note("vc_sus", 112, "D4", dur=5.5, vel=0.62, layer=0, release=1.5, shape=fade, pan=0.2)
    s.note("vc_trem", 112, "D3", dur=2.0, vel=0.62, layer=1, attack=0.02, release=1.0, shape=[(0, 1.5), (0.2, 1.0), (1, 0.3)])
    s.note("vc_trem", 112, "A3", dur=2.0, vel=0.54, layer=1, attack=0.02, release=1.0, shape=[(0, 1.5), (0.2, 1.0), (1, 0.3)],
           pan=-0.3)
    s.note("vn_trem", 112, "D6", dur=5.0, vel=0.44, attack=0.03, release=1.2, shape=fade)
    s.note("vn_trem", 112, "A4", dur=5.0, vel=0.66, attack=0.03, release=1.2, shape=fade)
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


def sub_hit(level, f_end=36.71):
    """Sine dropping to `f_end` (D1 = 36.7 Hz, from 58 Hz) with a 0.7 s decay; reinforces a drum hit."""
    n = int(1.4 * SR)
    t = np.arange(n) / float(SR)
    f = f_end * (1.0 + 0.58 * np.exp(-t / 0.035))
    ph = 2 * np.pi * np.cumsum(f) / SR
    y = np.sin(ph) * np.exp(-t / 0.28) * np.clip(t / 0.004, 0, 1) * (1 - t / t[-1])
    return np.stack([y, y], axis=1) * db(-19.0) * level


def make_hall_ir(seed):
    """Algorithmic hall: 24 ms pre-delay, sparse early reflections, ~2 s decorrelated
    tail whose high bands decay faster (dark tail) and whose lows are kept short and
    thin, so the drums and basses of the dense sections do not pile up in it."""
    rng = np.random.default_rng(seed)
    n = int(3.4 * SR)
    t = np.arange(n) / float(SR)
    bands = [(None, 180, 1.6), (180, 700, 1.9), (700, 2200, 2.0), (2200, 5500, 1.35), (5500, None, 0.75)]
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
    ir = signal.sosfilt(np.vstack([biquad("hp", 180), biquad("lp", 9000)]), ir, axis=0)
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


def mixdown(score):
    """Play the score into the instrument buses and mix them (hall, master EQ, ring-out).
    Returns (the 60 s pre-master mix, stems, reverb return, sample files used)."""
    rng = np.random.default_rng(SEED)
    n_total = int((PRE_S + TOTAL_S + TAIL_S) * SR)
    buses = {name: np.zeros((n_total, 2)) for name in INSTRUMENTS}
    buses["_sub"] = np.zeros((n_total, 2))
    rr_state, used = {}, {}
    for ev in score.events:
        name = ev["inst"]
        t = ev["beat"] * BEAT
        if name == "_sub":
            x, lead = sub_hit(ev["vel"], ev["freq"]), 0.0
        else:
            inst = INSTRUMENTS[name]
            ev = dict(ev)
            if any(abs(t - c) < 1e-9 for c in TIGHT_S):
                ev["tight"] = True              # everything written on a cut or a hit sits on the grid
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
    # master: sub-sonic filter, a little off the bottom and the low-mid build-up, and a
    # broad, gentle dip where the sound effects live
    mix = apply_eq(mix, [("hp", 24), ("ls", 100, -1.5), ("peak", 260, -2.0, 0.8), ("peak", 2600, -2.0, 0.6),
                         ("hs", 9000, 1.5)])
    i0 = int(PRE_S * SR)
    out = mix[i0:i0 + N_OUT].copy()
    # clean start, and a ring-out that reaches true silence before 59.6 s
    out[:32] *= (0.5 - 0.5 * np.cos(np.pi * np.arange(32) / 32.0))[:, None]
    # (players damping the ringing metal and skins, then a short closing fade)
    t = np.arange(N_OUT) / float(SR)
    damp = db(-RING_DAMP_DB_S * np.clip(t - RING_FROM_S, 0, None))
    f = np.clip((t - FADE_S[0]) / (FADE_S[1] - FADE_S[0]), 0, 1)
    out *= (damp * (0.5 + 0.5 * np.cos(np.pi * f)))[:, None]
    return out, stems, wet, used


def master(out):
    """Loudness, limiter, true-peak guard.
    Returns (limited, the same before the limiter, master gain, max gain reduction in dB)."""
    out = out.copy()
    gr, master_gain = 0.0, 1.0
    lim = out
    for _ in range(3):
        g = db(TARGET_LUFS - lufs(lim))
        out *= g
        master_gain *= g
        lim, gr = limiter(out, db(CEILING_DB))
    tp = true_peak(lim)
    if tp > db(TRUE_PEAK_DB - 0.05):       # 0.05 dB of margin for the dither
        lim *= db(TRUE_PEAK_DB - 0.05) / tp
    return lim, out, master_gain, gr


def render(report=True, stems_dir=None):
    score = build_score()
    out, stems, wet, used = mixdown(score)
    lim, pre, master_gain, gr = master(out)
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
    i0 = int(PRE_S * SR)
    if stems_dir:                       # debugging aid: dry stems + reverb return
        os.makedirs(stems_dir, exist_ok=True)
        for name, bus in list(stems.items()) + [("reverb", wet)]:
            write_wav16(os.path.join(stems_dir, name.strip("_") + ".wav"), bus[i0:i0 + N_OUT] * master_gain)
    if report:
        print("wrote %s (%d frames)" % (OUT_WAV, len(q)))
        print("master gain %.2f dB" % to_db(master_gain))
        print("pre-limiter peak per section (dBFS): " + " ".join(
            "%.1f" % to_db(np.abs(pre[int(a * SR):int(e * SR)]).max()) for _n, a, e in SECTIONS))
        over = np.abs(pre).max(axis=1) > db(CEILING_DB)
        print("events %d, samples used %d, limiter max gain reduction %.2f dB, %.3f s above the ceiling before it" % (
            len(score.events), len(used), gr, over.sum() / float(SR)))
        print("stems: peak dBFS / RMS dBFS per section (pre-master gain)")
        print("  %-8s    %6s | %s" % ("", "", " ".join("%6.6s" % n for n, _a, _e in SECTIONS)))
        for name, bus in list(stems.items()) + [("reverb", wet)]:
            b = bus[i0:i0 + N_OUT]
            sc = " ".join("%6.1f" % to_db(np.sqrt(np.mean(b[int(a * SR):int(e * SR)] ** 2)))
                          for _n, a, e in SECTIONS)
            print("  %-8s pk %6.1f | %s" % (name, to_db(np.abs(b).max()), sc))
        unused = [(r, p) for _n, r, p in all_files() if (r, p) not in used]
        if unused:
            print("listed but unused by the score:")
            for r, p in unused:
                print("   ", r, p)
    return used



# --------------------------------------------------------------------------
# Sources list (nothing is fetched or deleted here)
# --------------------------------------------------------------------------
def write_sources(used):
    lines = ["# Music sample sources: the 60 s showcase score", "",
             "Samples used by `tools/music/showcase-60s.py` to render `art/music/showcase-60s.wav`.",
             "Every file is an individual WAV from one of two Versilian Studios libraries, both",
             "released under **CC0 1.0 Universal** (public-domain dedication). No other audio",
             "sources are used; this file is regenerated by the script on every render, from the",
             "samples the score actually played. (The 30 s score has its own list, `SOURCES.md`.)", ""]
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


def check():
    """Every listed sample must already be on disk; this script never downloads."""
    missing = [(repo, rel) for _n, repo, rel in all_files()
               if not os.path.exists(os.path.join(SAMPLES_DIR, repo, rel))]
    for repo, rel in missing:
        print("missing:", repo, rel)
    print("%d files listed, %d missing, in %s" % (len(all_files()), len(missing), SAMPLES_DIR))
    return not missing


# --------------------------------------------------------------------------
# Verification (reads the WAV back from disk)
# --------------------------------------------------------------------------
def accent_onset(mono, cut_s, band=(30.0, 8000.0), win_ms=10.0, frac=0.2):
    """Where an accent starts: the leading edge of the energy envelope near a cut.

    Envelope = squared Hilbert envelope of the band, averaged over a centred `win_ms`
    window.  The onset is the first upward crossing, within +/-50 ms of the cut, of the
    level `frac` of the way from the quietest point just before the cut to the loudest
    point in the 60 ms after it, corrected so that an ideal step reads zero.  (The 30 s
    score measured the half-way point of the low band alone; in this denser score that
    point wanders by up to 17 ms between the stroke of a drum and the bloom of the basses
    under it, with every stroke exactly on the grid, so the leading edge is used instead
    and the low band is reported separately as the weight of the accent.)
    Returns (onset in ms relative to the cut, rise in dB, level reached in dBFS)."""
    lo, hi = int((cut_s - 0.25) * SR), int((cut_s + 0.35) * SR)
    pad = max(0, -lo)
    seg = np.concatenate([np.zeros(pad), mono[max(0, lo):hi]])
    sos = signal.butter(4, list(band), "bandpass", fs=SR, output="sos")
    energy = uniform_filter1d(np.abs(signal.hilbert(signal.sosfiltfilt(sos, seg))) ** 2,
                              int(win_ms / 1000.0 * SR), mode="constant")
    tt = (np.arange(len(seg)) + lo) / float(SR) - cut_s
    base = energy[(tt >= -0.06) & (tt <= 0.0)].min()
    top = energy[(tt >= -0.01) & (tt <= 0.06)].max()
    level = base + frac * (top - base)
    win = np.flatnonzero((tt >= -0.05) & (tt <= 0.05))
    up = [i for i in win[1:] if energy[i - 1] < level <= energy[i]]
    onset = 1000.0 * tt[up[0]] + (0.5 - frac) * win_ms if up else float("nan")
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
    for c in TIGHT_S:
        x = ml + int(c / TOTAL_S * width)
        cut = c in CUTS_S
        d.line([(x, mt), (x, mt + height)], fill=(255, 255, 255) if cut else (150, 150, 160), width=1)
        if cut:
            d.text((x + 3, 6), "%g" % c, fill=(255, 255, 255))
    d.text((ml + 4, mt + height + 8), "showcase-60s.wav  log-frequency spectrogram, 80 dB range; "
           "cyan lines bracket the 1-5 kHz SFX band; white lines = picture cuts (s), grey = other hits",
           fill=(200, 200, 200))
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
    ok &= check("true peak (4x) <= -1 dBTP", to_db(tp) <= TRUE_PEAK_DB, "%.2f dBTP" % to_db(tp))
    ok &= check("clipped samples", int((np.abs(raw.astype(np.int32)) >= 32767).sum()) == 0,
                "%d at full scale" % int((np.abs(raw.astype(np.int32)) >= 32767).sum()))
    dc = x.mean(axis=0)
    ok &= check("DC offset", np.abs(dc).max() < 1e-4, "L %.2e  R %.2e" % (dc[0], dc[1]))
    first = np.abs(raw[:int(0.010 * SR)].astype(np.int32)).max()
    ok &= check("starts at t=0", first > 300, "peak in first 10 ms = %.1f dBFS" % to_db(first / 32768.0))
    head = to_db(np.sqrt(np.mean(x[:int(0.25 * SR)] ** 2)))
    ok &= check("full presence from the first sample", head > -24.0, "RMS of the first 250 ms = %.1f dBFS" % head)
    last = np.abs(raw[-int(0.050 * SR):].astype(np.int32)).max()
    ok &= check("last 50 ms silent", last == 0, "max |sample| = %d" % last)
    tail = to_db(np.sqrt(np.mean(x[int(SILENT_FROM_S * SR):] ** 2)))
    ok &= check("down to silence by %.1f s" % SILENT_FROM_S, tail < -60.0, "RMS from there to the end = %.1f dBFS" % tail)
    rms_all = np.sqrt(np.mean(x ** 2))
    loud = lufs(x)
    ok &= check("integrated loudness about %.0f LUFS" % TARGET_LUFS, abs(loud - TARGET_LUFS) <= 0.3,
                "%.2f LUFS (BS.1770), RMS %.2f dBFS, crest %.1f dB" % (
                    loud, to_db(rms_all), to_db(pk / 32768.0) - to_db(rms_all)))
    print("  RMS per section (dBFS, both channels):")
    level = {}
    for name, a, e in SECTIONS:
        seg = x[int(a * SR):int(e * SR)]
        level[name] = to_db(np.sqrt(np.mean(seg ** 2)))
        print("    %4.0f-%2.0f s %-10s %6.2f  peak %6.2f  %s" % (
            a, e, name, level[name], to_db(np.abs(seg).max()), "#" * max(0, int(round(level[name] + 40)))))
    body = [n for n, _a, _e in SECTIONS if n not in ("last hit", "ring-out")]
    top = max(body, key=lambda n: level[n])
    ok &= check("finale is the loudest section", top == "finale", "max = %s" % top)
    thin = sorted(sorted(body, key=lambda n: level[n])[:2])
    ok &= check("the two breathers are the quietest", thin == ["breather 1", "breather 2"], "two quietest = %s" % thin)
    print("  each hit: where it starts (leading edge, 30 Hz - 8 kHz), its weight (rise of the 30-250 Hz band")
    print("  over the 60 ms before it), its size (RMS of its first 200 ms) and its brightness (how much of its")
    print("  first 250 ms lies above 1 kHz; under a loud sound effect, *, no more than %.0f dB):" % SFX_BRIGHT_DB)
    above = signal.sosfiltfilt(signal.butter(4, 1000.0, "highpass", fs=SR, output="sos"), mono)
    size = {}
    for c in HITS_S:
        ms, _rise, _lvl = accent_onset(mono, c)
        _ms, rise, lvl = accent_onset(mono, c, band=(30.0, 250.0), win_ms=30.0, frac=0.5)
        size[c] = to_db(np.sqrt(np.mean(x[int(c * SR):int((c + 0.2) * SR)] ** 2)))
        a, e = int(c * SR), int((c + 0.25) * SR)
        bright = 10 * np.log10(np.mean(above[a:e] ** 2) / np.mean(mono[a:e] ** 2))
        dull = c not in SFX_S or bright <= SFX_BRIGHT_DB
        ok &= check("hit %4.1f s%s" % (c, "*" if c in SFX_S else " "), abs(ms) <= 10.0 and rise >= 6.0 and dull,
                    "starts %+5.1f ms, low band +%4.1f dB to %5.1f dBFS, size %5.1f dBFS, above 1 kHz %5.1f dB" % (
                        ms, rise, lvl, size[c], bright))
    big = max(HITS_S, key=lambda c: size[c])
    ok &= check("the hit at %.1f s is the biggest" % BIGGEST_HIT_S, big == BIGGEST_HIT_S, "biggest = %.1f s (%.1f dBFS)" % (big, size[big]))
    # spectral balance
    f, p = signal.welch(mono, fs=SR, nperseg=16384)
    tot = p.sum()
    bands = [(20, 250), (250, 1000), (1000, 5000), (5000, 20000), (2000, 6000)]
    print("  energy share: " + ", ".join("%d-%d Hz %.1f%% (%.1f dB)" % (
        a, b, 100 * p[(f >= a) & (f < b)].sum() / tot, 10 * np.log10(p[(f >= a) & (f < b)].sum() / tot))
        for a, b in bands))
    sfx = 10 * np.log10(p[(f >= 2000) & (f < 6000)].sum() / tot)
    ok &= check("leaves the 2-6 kHz band to the sound effects", sfx < -14.0, "%.1f dB of the total energy" % sfx)
    if png:
        spectrogram_png(mono, png)
        print("  spectrogram: %s" % png)
    print("RESULT: %s" % ("all checks passed" if ok else "CHECK FAILURES"))
    return ok


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "render"
    if cmd == "check":
        sys.exit(0 if check() else 1)
    elif cmd == "render":
        render(stems_dir=sys.argv[2] if len(sys.argv) > 2 else None)
    elif cmd == "verify":
        sys.exit(0 if verify(sys.argv[2] if len(sys.argv) > 2 else None) else 1)
    else:
        sys.exit(__doc__)
