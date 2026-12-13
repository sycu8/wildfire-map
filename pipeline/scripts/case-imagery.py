"""Build public before/after comparisons. Reads COG windows only, never writes D1.
Run with uv run scripts/case-imagery.py OUTPUT_DIR [case_id ...].
"""
# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "Pillow", "rasterio>=1.4", "requests", "pyproj"]
# ///
import base64
import concurrent.futures as cf
import datetime as dt
import io
import json
import math
import os
import pathlib
import re
import sys
import time
import threading
from urllib.parse import urlparse

import certifi
import numpy as np
import rasterio as rio
import requests
from PIL import Image
from pyproj import Transformer
from rasterio.warp import reproject, Resampling, transform_bounds

AWS = 'https://earth-search.aws.element84.com/v1'
PC = 'https://planetarycomputer.microsoft.com/api/stac/v1'
HOST = 'https://chayrung.vn'
ZONE = dt.timezone(dt.timedelta(hours=7))
SIZE = 2400
MIN_VALID = .65
OUT = pathlib.Path(sys.argv[1] if len(sys.argv)>1 else 'comparisons')
BANDS = ['red','green','blue','nir08','swir22']
os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',CURL_CA_BUNDLE=certifi.where(),
                  GDAL_HTTP_TIMEOUT='17',GDAL_HTTP_CONNECTTIMEOUT='8',GDAL_HTTP_MAX_RETRY='1',
                  GDAL_HTTP_RETRY_DELAY='1',GDAL_HTTP_MULTIRANGE='SERIAL',GDAL_HTTP_MERGE_CONSECUTIVE_RANGES='YES')

def get(url, **params):
    for i in range(3):
        try:
            r=requests.get(url,params=params,timeout=20)
            r.raise_for_status()
            return r.json()
        except requests.RequestException:
            if i==2: raise
            time.sleep(1+i)

def scenes(c, sensor, day):
    x,y=c['lon'],c['lat']
    first=day-dt.timedelta(days=75)
    last=min(dt.datetime.now(ZONE).date(),day+dt.timedelta(days=75))
    col='landsat-c2-l2' if sensor=='L' else 'sentinel-2-l2a'
    api=PC if sensor=='L' else AWS
    js=get(api+'/search',collections=col,bbox=f'{x-.0001},{y-.0001},{x+.0001},{y+.0001}',
           datetime=f'{first}T00:00:00Z/{last}T23:59:59Z',limit=100)
    for i in js['features']:
        w,south,e,north=i['bbox']
        if not (w<=x<=e and south<=y<=north):continue
        props=i['properties']
        if sensor=='L' and not i['id'].startswith(('LC08','LC09')):continue
        d=dt.datetime.fromisoformat(props['datetime'].replace('Z','+00:00')).astimezone(ZONE).date()
        i['day']=str(d)
        i['age']=(d-day).days
        i['score']=float(props.get('eo:cloud_cover',100))+.65*abs(i['age'])
        i['link']=api+'/collections/'+col+'/items/'+i['id']
        if -75<=i['age']<=-2 or 3<=i['age']<=75:yield i

def grid(c,res):
    lon,lat=c['lon'],c['lat']
    crs=32601+int((lon+180)//6)
    x,y=Transformer.from_crs(4326,crs,always_xy=True).transform(lon,lat)
    return crs,rio.transform.from_origin(x-SIZE/2,y+SIZE/2,res,res),SIZE//res

def read(url,g,continuous=False):
    crs,aff,n=g
    out=np.zeros((n,n),dtype=np.float32)
    with rio.open(url) as ds:
        bounds=transform_bounds(crs,ds.crs,*rio.transform.array_bounds(n,n,aff))
        win=rio.windows.from_bounds(*bounds,transform=ds.transform)
        win=rio.windows.Window(math.floor(win.col_off)-2,math.floor(win.row_off)-2,
                               math.ceil(win.width)+5,math.ceil(win.height)+5)
        win=win.intersection(rio.windows.Window(0,0,ds.width,ds.height))
        arr=ds.read(1,window=win)
        reproject(arr,out,src_transform=ds.window_transform(win),src_crs=ds.crs,
                  dst_transform=aff,dst_crs=crs,src_nodata=ds.nodata,dst_nodata=0,
                  resampling=Resampling.average if continuous else Resampling.nearest)
    return out

lock=threading.Lock()
access={}
def landsat_url(url):
    with lock:
        if access.get('expires',0)<time.time()+90:
            t=get('https://planetarycomputer.microsoft.com/api/sas/v1/token/landsat-c2-l2')
            access.update(expires=dt.datetime.fromisoformat(t['msft:expiry'].replace('Z','+00:00')).timestamp(),query=t['token'])
        return url+'?'+access['query'].lstrip('?')

def fetch(i,k,g,s):
    a=i['assets'][k]
    u=a['href']
    assert urlparse(u).scheme=='https'
    if s=='L':
        assert urlparse(u).hostname=='landsateuwest.blob.core.windows.net'
        u=landsat_url(u)
        assert urlparse(u).hostname=='landsateuwest.blob.core.windows.net'
    else:assert urlparse(u).hostname=='sentinel-cogs.s3.us-west-2.amazonaws.com'
    arr=read(u,g,k in BANDS)
    if k not in BANDS:return arr.astype('uint16')
    band=a['raster:bands'][0]
    offset=0 if i['properties'].get('earthsearch:boa_offset_applied') else band.get('offset',0)
    return np.where(arr>0, arr*band['scale']+offset,np.nan)

def clear(i,g,s):
    if s=='L':
        qa=fetch(i,'qa_pixel',g,s)
        mask=((qa & 63)==0)&((qa & 64)!=0)
    else:
        mask=np.isin(fetch(i,'scl',g,s),[4,5,6])
    if mask.mean()>=MIN_VALID:
        blue=fetch(i,'blue',g,s)
        mask &= (blue>0)&(blue<.18)
    return mask

def best(items,g,s,side):
    picks=[]
    for i in sorted((a for a in items if a['age']*side>0),key=lambda a:a['score'])[:10]:
        try:
            mask=clear(i,g,s)
            if mask.mean()>=MIN_VALID:picks.append((i,mask))
            if mask.mean()>.975 and abs(i["age"])<=18:break
            if len(picks)>=3:break
        except Exception as e:
            print('mask',i['id'],type(e).__name__,flush=True)
    return picks

def world(c,g):
    x,y=int(c['lon']//3)*3,int(c['lat']//3)*3
    tiles=[(x,y)]
    if c['lon']-x<.02:tiles.append((x-3,y))
    if x+3-c['lon']<.02:tiles.append((x+3,y))
    if c['lat']-y<.02:tiles.extend([(a,y-3) for a,_ in tiles])
    if y+3-c['lat']<.02:tiles.extend([(a,y+3) for a,_ in tiles])
    out=0
    for x,y in tiles:
        u=f'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N{y:02}E{x:03}_Map.tif'
        try:out=np.maximum(out,read(u,g))
        except rio.errors.WindowError:pass
    return np.isin(out,[10,95]),out>0
def picture(arr):
    buf=io.BytesIO()
    Image.fromarray(arr.astype('uint8')).save(buf,'WEBP',quality=91)
    return base64.b64encode(buf.getvalue()).decode()

def analyse(c,s,day):
    res=30 if s=='L' else 20
    g=grid(c,res)
    items=list(scenes(c,s,day))
    a=best(items,g,s,-1)
    if not a:return
    b=best(items,g,s,1)
    if not b:return
    pairs=[((mi & mj).mean()-.002*(j['age']-i['age']),i,j,mi & mj) for i,mi in a for j,mj in b]
    _,i,j,mask=max(pairs,key=lambda p:p[0])
    if mask.mean()<MIN_VALID:return
    with cf.ThreadPoolExecutor(4) as pool:
        base=pool.submit(world,c,g)
        bands=[list(pool.submit(fetch,z,k,g,s) for k in BANDS) for z in (i,j)]
        tree,covered=base.result()
        data=[np.stack([f.result() for f in fs]) for fs in bands]
    mask &= covered
    for d in data:
        mask &= np.isfinite(d).all(axis=0)&(d[3]>.005)&(d[0]>0)&(d[4]>0)
    if mask.mean()<MIN_VALID or not (mask&tree).any():return
    def idx(d,band):
        return (d[3]-d[band])/np.maximum(.0001,d[3]+d[band])
    def rgb(d):
        pixels=(255*np.clip(np.nan_to_num(d[:3])/0.32,0,1)**.7).transpose(1,2,0)
        pixels[~mask]=[104,113,129]
        return picture(pixels)
    def area(m):return round(float((mask&m).sum())*res*res/10000,2)
    def view(z,d):
        return dict(scene=z['id'],date=z['day'],url=z['link'],image=rgb(d),green=area(tree&(idx(d,0)>=.5)))
    delta=idx(data[0],4)-idx(data[1],4)
    decline=tree&(delta>=.27)
    chart=np.zeros((*tree.shape,3),dtype='uint8')
    chart[:]=[237,235,222]
    chart[tree]=[35,106,86]
    chart[decline]=[236,97,36]
    chart[~mask]=[104,113,129]
    return dict(sensor='Landsat 8/9' if s=='L' else 'Sentinel-2',resolution=res,
                valid=round(float(mask.mean())*100,1),tree=area(tree),decline=area(decline),
                before=view(i,data[0]),after=view(j,data[1]),change=picture(chart))

def context_only(c,day):
    # Show individually masked scenes without any area estimate when the
    # common clear footprint is too small. Never combine sensors in one pair.
    g=grid(c,20)
    scenes_s=list(scenes(c,'S',day))
    def quality(i):
        try:
            mask=clear(i,g,'S')
            return (float(mask.mean()),i,mask)
        except Exception:
            return (0,i,None)
    with cf.ThreadPoolExecutor(3) as pool:
        rows=list(pool.map(quality,scenes_s))
        pair=[]
        for side in [-1,1]:
            ranked=[r for r in rows if r[1]['age']*side>0 and r[0]>=.15]
            if not ranked:return None
            _,i,m=max(ranked,key=lambda r:r[0])
            rgb=np.stack(list(pool.map(lambda k:fetch(i,k,g,'S'),BANDS[:3])))
            m &= np.isfinite(rgb).all(axis=0)&(rgb[2]<.18)
            if m.mean()<.15:return None
            img=(255*np.clip(np.nan_to_num(rgb)/.32,0,1)**.7).transpose(1,2,0)
            img[~m]=[104,113,129]
            pair.append(dict(image=picture(img),scene=i['id'],date=i['day'],url=i['link'],valid=round(float(m.mean())*100,1)))
    return pair

def build(c):
    ident=c['id']
    assert re.fullmatch('[a-zA-Z0-9_-]{1,96}',ident)
    day=dt.date.fromisoformat(c['source_day'])
    dst=OUT/(ident+'.json')
    result=dict(id=ident,lat=c['lat'],lon=c['lon'],day=str(day),width=SIZE,products=[])
    if dst.exists():
        prev=json.loads(dst.read_text())
        if all(prev.get(k)==v for k,v in result.items() if k!='products'):result=prev
    if os.environ.get('CONTEXT_ONLY')=='1' and not result['products']:
        result['preview']=context_only(c,day)
        if result['preview']:
            dst.write_text(json.dumps(result,separators=(',',':')))
            print(ident,'preview',[(p['date'],p['valid']) for p in result['preview']])
        return
    for sensor in ('S','L'):
        if any(o['sensor'].startswith(sensor) for o in result['products']):continue
        try:
            p=analyse(c,sensor,day)
            print(ident,sensor,(p['valid'],p['before']['date'],p['after']['date']) if p else 'cloud/no pair',flush=True)
            if p:
                result.pop('preview',None)
                result['products'].append(p)
                dst.write_text(json.dumps(result,separators=(',',':')))
        except Exception as e:
            print(ident,sensor,'failed',type(e).__name__,flush=True)

if __name__=='__main__':
    OUT.mkdir(exist_ok=True,parents=True)
    query={'limit':100}
    cases=[]
    while True:
        page=get(HOST+'/api/incidents',**query)
        cases.extend(c for c in page['items'] if c.get('source_day') and
                     (len(sys.argv)<3 or c['id'] in sys.argv[2:]))
        if not page.get('next_cursor'):break
        query['cursor']=page['next_cursor']
    cases.sort(key=lambda c:c['province_code']!='52')
    with cf.ThreadPoolExecutor(3) as pool:list(pool.map(build,cases))
