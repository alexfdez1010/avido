# Mixes narration, ducked music and soft impacts into one track per language; writes the scene timings.
import json,os,subprocess,sys
ROOT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'composition/assets/')
MUSIC=os.path.abspath(sys.argv[1]); HIT='sfx/impactSoft_medium_001.ogg'
os.chdir(ROOT)
dur=lambda f: float(subprocess.run(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',f],capture_output=True,text=True).stdout)
for l in ('es','en'):
    t=.55; at=[]
    for i in range(8):
        d=dur(f'voice/{l}-{i}.mp3'); at.append((round(t,3),round(t+d,3))); t+=d+(.12 if i==6 else .22)
    total=round(at[-1][1]+1.5,2)
    cuts=[round(a-.18,2) for a,_ in at]; cuts[0]=0
    json.dump({'voice':at,'cuts':cuts,'total':total},open(f'audio/timing-{l}.json','w'))
    inp=[];fl=[]
    for i,(a,_) in enumerate(at): inp+=['-i',f'voice/{l}-{i}.mp3']; fl.append(f'[{i}]aresample=48000,aformat=channel_layouts=stereo,adelay={int(a*1000)}:all=1[v{i}]')
    inp+=['-i',MUSIC]+['-i',HIT]
    fl.append(''.join(f'[v{i}]' for i in range(8))+f'amix=8:normalize=0,highpass=f=70,loudnorm=I=-16:TP=-1.5:LRA=7,aresample=48000,apad=whole_dur={total}[vo];[vo]asplit[vo1][vo2]')
    fl.append(f'[8]aresample=48000,aformat=channel_layouts=stereo,atrim=0:{total},volume=0.34,afade=t=in:d=0.4,afade=t=out:st={total-1.8}:d=1.8[m];[m][vo2]sidechaincompress=threshold=0.02:ratio=5:attack=60:release=500[md]')
    h=cuts[1:7]; fl.append(f'[9]aresample=48000,aformat=channel_layouts=stereo,volume=0.4,asplit={len(h)}'+''.join(f'[h{i}]' for i in range(len(h))))
    for i,c in enumerate(h): fl.append(f'[h{i}]adelay={int(c*1000)}:all=1[k{i}]')
    fl.append('[vo1][md]'+''.join(f'[k{i}]' for i in range(len(h)))+f'amix={2+len(h)}:normalize=0:duration=first,alimiter=limit=0.89,atrim=0:{total}[o]')
    subprocess.run(['ffmpeg','-v','error','-y',*inp,'-filter_complex',';'.join(fl),'-map','[o]','-b:a','192k',f'audio/mix-{l}.mp3'],check=True)
    print(l,total,cuts)
