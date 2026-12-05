"""Original procedurally composed KENT loop. No external recordings or melodies."""
import json, math, pathlib, subprocess, wave
import numpy as np
from scipy.signal import butter, sosfilt

ROOT = pathlib.Path(__file__).resolve().parent
SR = 44100
DURATION = 16.0
BEAT = 2/3
N = int(SR*DURATION)
rng = np.random.default_rng(28042026)
out = np.zeros((N,2), dtype=np.float64)

def frequency(note):
    return 440.0*2**((note-69)/12)

def lowpass(x, cutoff=4500):
    return sosfilt(butter(2, cutoff, fs=SR, output='sos'), x)

def highpass(x, cutoff=5000):
    return sosfilt(butter(2, cutoff, fs=SR, btype='highpass', output='sos'), x)

def add(x, when, level=1., pan=0.):
    start=int(round(when*SR))
    idx=(np.arange(len(x))+start)%N
    if x.ndim==1:
        x=np.column_stack((x*np.sqrt((1-pan)/2), x*np.sqrt((1+pan)/2)))
    np.add.at(out, idx, level*x)

def pad(note, duration, phase):
    t=np.arange(int(SR*duration))/SR
    f=frequency(note)
    attack=1-np.exp(-t/0.15)
    release=np.clip((duration-t)/0.8,0,1)
    env=attack*release*0.74
    left=(np.sin(2*np.pi*f*0.999*t+phase)+0.20*np.sin(2*np.pi*f*2*t+phase)+0.07*np.sin(2*np.pi*f*3*t))
    right=(np.sin(2*np.pi*f*1.001*t+phase)+0.20*np.sin(2*np.pi*f*2.001*t+phase)+0.07*np.sin(2*np.pi*f*3.001*t))
    return np.column_stack((lowpass(left)*env,lowpass(right)*env))

def pluck(note):
    t=np.arange(int(SR*1.6))/SR
    f=frequency(note)
    env=(1-np.exp(-t/0.008))*np.exp(-t/0.36)
    wave=np.sin(2*np.pi*f*t)+0.24*np.sin(2*np.pi*2*f*t)*np.exp(-t/0.18)+0.06*np.sin(2*np.pi*3*f*t)
    return lowpass(wave,2400)*env

def bass(note, duration):
    t=np.arange(int(SR*duration))/SR
    f=frequency(note)
    env=(1-np.exp(-t/0.012))*np.exp(-t/0.35)*np.clip((duration-t)/0.1,0,1)
    return (np.sin(2*np.pi*f*t)+0.13*np.sin(2*np.pi*2*f*t))*env

def kick():
    t=np.arange(int(SR*.3))/SR
    f=46+60*np.exp(-t/0.025)
    phase=2*np.pi*np.cumsum(f)/SR
    return np.sin(phase)*np.exp(-t/.085)*(1-np.exp(-t/.002))

def snare():
    t=np.arange(int(SR*.2))/SR
    noise=highpass(lowpass(rng.normal(size=len(t)),3600),550)
    env=(1-np.exp(-t/.001))*np.exp(-t/.034)
    return (noise*.65+np.sin(2*np.pi*180*t)*.13)*env

def hat():
    t=np.arange(int(SR*.08))/SR
    noise=highpass(rng.normal(size=len(t)),6500)
    return noise*np.exp(-t/.012)*(1-np.exp(-t/.0006))

# Six original bars in C minor, 90 bpm. The note/time choices are composed here.
chords=[[48,51,55,58,62],[44,51,55,60],[51,55,58,62,65],[46,53,55,62],[44,51,55,60],[43,50,53,58]]
roots=[36,32,39,34,32,31]
melody=[[(.5,72),(2.25,67),(3.5,74)],[(.75,72),(2.5,67)],[(.5,70),(2.,74),(3.25,77)],[(.75,74),(2.5,70)],[(.5,72),(2.25,67),(3.5,63)],[(.75,70),(2.5,67)]]
for bar,(chord,root) in enumerate(zip(chords,roots)):
    start=bar*4*BEAT
    for i,note in enumerate(chord):
        add(pad(note,4*BEAT+.6,0.3+i*.43),start,.035/np.sqrt(len(chord)))
    for pos in [0,1.65,2.5]:
        add(bass(root,.55),start+pos*BEAT,.13)
    for pos in [0,2.0,3.5] if bar%2==0 else [0,1.75,2.75]:
        add(kick(),start+pos*BEAT,.22)
    for pos in [1,3]:
        add(snare(),start+pos*BEAT,.085,pan=-.03)
    for i in range(8):
        pos=i*.5+(0.045 if i%2 else 0)
        add(hat(),start+pos*BEAT,.023 if i%2==0 else .016,pan=(-.27 if i%2==0 else .28))
    for pos,note in melody[bar]:
        tone=pluck(note)
        add(tone,start+pos*BEAT,.075,pan=(-.15 if bar%2 else .15))
        add(tone,start+pos*BEAT+.27,.015,pan=.35)
        add(tone,start+pos*BEAT+.54,.008,pan=-.35)

# Gentle stereo room and tape-like rounding; no abrupt endpoints.
dry=out.copy()
for delay,wet in [(0.041,.08),(.077,.05),(.137,.035),(.223,.02)]:
    out += np.roll(dry,int(delay*SR),axis=0)[:,::-1]*wet
out=np.tanh(out*1.7)/1.7
out *= .1 / np.sqrt(np.mean(out**2))
peak=np.max(np.abs(out))
if peak>.85: out*=.85/peak
rms=float(np.sqrt(np.mean(out**2)))
peak=float(np.max(np.abs(out)))
# Tiny linear endpoint ramps prevent clicks in standalone use.
fade=int(SR*.015)
out[:fade] *= np.linspace(0,1,fade)[:,None]
out[-fade:] *= np.linspace(1,0,fade)[:,None]
path=ROOT/'night-shift-original.wav'
with wave.open(str(path),'wb') as f:
    f.setnchannels(2);f.setsampwidth(2);f.setframerate(SR)
    f.writeframes((np.clip(out,-1,1)*32767).astype('<i2').tobytes())
print(json.dumps({'file':str(path),'duration':DURATION,'bpm':90,'rms_dbfs':round(20*np.log10(rms),2),'peak_dbfs':round(20*np.log10(peak),2),'clipped_samples':int(np.sum(np.abs(out)>=1))},ensure_ascii=False),flush=True)
