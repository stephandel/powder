# Vergleicht den gerechneten Neuschnee mit Handmessungen des SLF über zwei Winter: python3 tools/eichung-winter.py [Ordner für Zwischenstände]
# Lädt einmal rund 90 MB (SLF, CC BY 4.0) und etwa 15 Abrufe bei Open-Meteo; Zwischenstände werden wiederverwendet.
import csv,json,urllib.request,math,statistics as st,collections,concurrent.futures as cf,os,sys,io,tempfile
os.chdir(sys.argv[1] if len(sys.argv)>1 else tempfile.mkdtemp())
SLF='https://measurement-data.slf.ch/study-plot/'
if not os.path.exists('hnst.csv'): open('hnst.csv','wb').write(urllib.request.urlopen(SLF+'stations.csv',timeout=60).read())
if not os.path.exists('hn.csv'):
    with urllib.request.urlopen(SLF+'data/all-stations.csv',timeout=300) as r: z=[x for i,x in enumerate(io.TextIOWrapper(r)) if i==0 or x.split(',')[1]>='2024-10-01']
    open('hn.csv','w').writelines(z)
m=collections.defaultdict(dict)
for r in csv.DictReader(open('hn.csv')):
    if r['HN_1D']!='': m[r['station_code']][r['measure_date'][:10]]=float(r['HN_1D'])
S={r['station_code']:r for r in csv.DictReader(open('hnst.csv')) if r['active']=='True' and float(r['elevation'])>=1200}
C=sorted(c for c in S if c in m)[::2]
print('Stationen',len(C))
W={'24/25':('2024-12-01','2025-03-31'),'25/26':('2025-12-01','2026-03-31'),'Dez 26':('2026-12-01','2026-12-28')}
def hol(a):
    w,i=a;f=f'om_{w.replace("/","").replace(" ","")}_{i}.json'
    if not os.path.exists(f):
        T=C[i:i+10];q=lambda k:','.join(S[c][k] for c in T);v,b=W[w]
        u=f"https://historical-forecast-api.open-meteo.com/v1/forecast?latitude={q('lat')}&longitude={q('lon')}&elevation={q('elevation')}&hourly=snowfall,temperature_2m&start_date={v}&end_date={b}&timezone=GMT"
        open(f,'wb').write(urllib.request.urlopen(u,timeout=90).read())
    return w,i,json.load(open(f))
def korr(X,Y):
    a,b=st.mean(X),st.mean(Y); n=math.sqrt(sum((x-a)**2 for x in X)*sum((y-b)**2 for y in Y)); return sum((x-a)*(y-b) for x,y in zip(X,Y))/n if n else 0
rho=lambda T:67.92+51.25*math.exp(min(T,2)/2.59)
D=[] # winter,station,hoehe,monat,tag,gemessen,fest,kalt,temp
with cf.ThreadPoolExecutor(3) as ex:
    for w,i,r in ex.map(hol,[(w,i) for w in W for i in range(0,len(C),10)]):
        for c,o in zip(C[i:i+10],r):
            h=o['hourly'];ix={t:k for k,t in enumerate(h['time'])}
            for d,g in m[c].items():
                k=ix.get(d+'T06:00')
                if k is None or k<24: continue
                s=h['snowfall'][k-23:k+1];t=h['temperature_2m'][k-23:k+1]
                if None in s or None in t: continue
                D.append((w,c,float(S[c]['elevation']),d[5:7],d,g,sum(s),sum(x/.7*100/rho(y) for x,y in zip(s,t)),st.mean(t)))
def zeile(n,L):
    if len(L)<30: return
    G=sum(x[5] for x in L);o=[n.ljust(22),str(len(L)).rjust(6),f"gemessen {G/len(L):5.2f}/Tag"]
    for j,nm in((6,'fest 0,7'),(7,'Powder')):
        o.append(f"{nm}: {sum(x[j] for x in L)/G*100:4.0f}% MAE {st.mean(abs(x[j]-x[5]) for x in L):4.2f} r {korr([x[j] for x in L],[x[5] for x in L]):.2f}")
    print(' | '.join(o))
zeile('alle',D)
for w in W: zeile(w,[x for x in D if x[0]==w])
for mo in('12','01','02','03'): zeile('Monat '+mo,[x for x in D if x[3]==mo])
for a,b in((1200,1500),(1500,1800),(1800,2200),(2200,3000),(2000,3000)): zeile(f'{a}-{b} m',[x for x in D if a<=x[2]<b])
zeile('Tage >=10 gemessen',[x for x in D if x[5]>=10]); zeile('Tage Powder >=10',[x for x in D if x[7]>=10])
for a,b in((-40,-10),(-10,-6),(-6,-3),(-3,0),(0,9)): zeile(f'Mittel {a}..{b} C',[x for x in D if a<=x[8]<b])
