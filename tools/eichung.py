# Vergleicht gerechneten Neuschnee (Open-Meteo) mit Tageswerten der SLF-Stationen: python3 tools/eichung.py
import json,urllib.request,urllib.error,math,time,statistics as st
def korr(X,Y):
    a,b=st.mean(X),st.mean(Y); return sum((x-a)*(y-b) for x,y in zip(X,Y))/math.sqrt(sum((x-a)**2 for x in X)*sum((y-b)**2 for y in Y))
def get(u):
    try: return json.load(urllib.request.urlopen(u,timeout=60))
    except urllib.error.HTTPError as e: return {"fehler":e.code,"t":e.read()[:200].decode()}
B="https://measurement-api.slf.ch/public/api/"
for p in (3,7,14):
    d=get(B+f"imis/daily-snow?period_in_days={p}"); print(p, len(d) if isinstance(d,list) else d)
    if isinstance(d,list): ds=d
tage=sorted({x["measure_date"][:10] for x in ds}); print(tage)
stn={s["code"]:s for s in get(B+"imis/stations")}
m={}
for x in ds: m.setdefault(x["station_code"],{})[x["measure_date"][:10]]=x["HN_1D"]
C=[c for c in m if c in stn and all(v is not None for v in m[c].values()) and len(m[c])==len(tage)]
C=sorted(C)[::3][:45]; print("Stationen",len(C))
q=lambda k:",".join(str(stn[c][k]) for c in C)
r=get(f"https://api.open-meteo.com/v1/forecast?latitude={q('lat')}&longitude={q('lon')}&elevation={q('elevation')}&hourly=snowfall,temperature_2m&past_days=14&forecast_days=1&timezone=GMT")
def dichte(T): return 67.92+51.25*math.exp(min(T,2)/2.59)
gm=[];g7=[];gt=[]
import datetime
# HN_1D zum Datum D: Fenster unklar, darum Summe über alle Tage und zwei Fensterlagen
for lage,off in (("D 00-24",0),("D-1 08 bis D 08",-16)):
    M=[];A=[];K=[];TM=[];TA=[];TK=[]
    for c,o in zip(C,r):
        t=o["hourly"]["time"];ix={x:i for i,x in enumerate(t)};s7=sk=sm=0;ok=False
        for D in tage:
            k=ix.get(D+"T00:00"); 
            if k is None: continue
            a=k+off; 
            if a<0: continue
            S=o["hourly"]["snowfall"][a+1:a+25];T=o["hourly"]["temperature_2m"][a+1:a+25]
            x7=sum(S);xk=sum(s/0.7*100/dichte(tt) for s,tt in zip(S,T))
            s7+=x7;sk+=xk;sm+=m[c][D];ok=True;TM.append(m[c][D]);TA.append(x7);TK.append(xk)
        if ok: M.append(sm);A.append(s7);K.append(sk)
    f=lambda X,Y:(round(sum(X)/sum(Y),2),round(st.mean(abs(x-y) for x,y in zip(X,Y)),1),round(korr(X,Y),2))
    print(lage,"Summe gemessen Ø",round(st.mean(M),1),"| 0,7 fest: Verhältnis, mittl. Fehler, Korrelation",f(A,M),"| kalt=locker",f(K,M))
    print("   je Tag: 0,7",f(TA,TM)," kalt",f(TK,TM), "Tage mit ≥10 cm gemessen: ",f(*zip(*[(a,y) for a,y in zip(TA,TM) if y>=10])),f(*zip(*[(a,y) for a,y in zip(TK,TM) if y>=10])))
