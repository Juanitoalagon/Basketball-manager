"""Tabla de jugadores históricos de la NBA (v0.34) -> src/data/historicos.ts

Fuentes (datos reales):
 - Estadísticas por temporada 1980-2017: Basketball-Reference, en el conjunto de Kaggle «NBA Players stats since 1950»
   (drgilermo), copia de github.com/Habet/CSE270 (data/nba_players.rda).
 - Altura y años de carrera: índice de jugadores de NBA.com (github.com/deananalyst/nba-player-analysis).
Uso: python3 scripts/historicos.py temporadas.pkl indice.csv
"""
import json, re, sys, unicodedata
import numpy as np, pandas as pd

BASE = [93.5, 90, 87, 84, 81, 79, 77, 74, 71, 68, 64, 61]          # la misma curva que src/core/level.ts
RANKS = [5, 10, 25, 50, 100, 150, 250, 400, 600, 900, 1300, 1800]
def level(rank):
    return float(np.interp(np.log(rank), np.log(RANKS), BASE)) if rank >= 5 else 93.5 + (5 - rank) * 0.9

def norm(x):
    x = unicodedata.normalize('NFD', x); x = ''.join(c for c in x if not unicodedata.combining(c))
    return re.sub(r'[^a-z ]', '', x.lower().replace('*', '')).strip()

s = pd.read_pickle(sys.argv[1]); idx = pd.read_csv(sys.argv[2], encoding='utf-8-sig')
s = s.rename(columns={c: str(c) for c in s.columns}); s = s[s.Year >= 1980].copy()
num = ['Year','Age','G','MP','PER','X3PAr','FTr','ORB.','DRB.','AST.','STL.','BLK.','USG.','WS.48','BPM','X3P','FT.','PTS','TRB','AST','TS.','FTA','X3PA']
for c in num: s[c] = pd.to_numeric(s[c], errors='coerce').astype(float)
s['Player'] = s.Player.astype(str); s['Pos'] = s.Pos.astype(str); s['Tm'] = s.Tm.astype(str)
# Traspasados a mitad de año: la fila TOT resume la temporada.
s['tot'] = (s.Tm == 'TOT').astype(int)
s = s.sort_values(['Year', 'Player', 'Age', 'tot'], ascending=[True, True, True, False]).drop_duplicates(['Year', 'Player', 'Age'])
s['born'] = s.Year - s.Age
s = s[s.MP >= 1000].copy()
g = s.groupby('Year')
z = lambda c: (s[c] - g[c].transform('mean')) / g[c].transform('std')
s['score'] = (z('PER') + z('BPM') + z('WS.48')) / 3 + 0.35 * z('MP')
s['rank'] = g['score'].rank(ascending=False)
s['lvl'] = (s['rank'] * 1.2).map(level)          # puesto en la NBA -> puesto mundial aproximado
s['x36'] = s.X3P / s.MP * 36; s['ftp'] = s['FT.'].where(s.FTA >= 40)
feats = {'uso': 'USG.', 'tres': 'x36', 'tl': 'ftp', 'faltas': 'FTr', 'reo': 'ORB.', 'red': 'DRB.', 'pase': 'AST.', 'robo': 'STL.', 'tapon': 'BLK.'}
for k, c in feats.items(): s['p_' + k] = (g[c].rank(pct=True) * 98 + 0.5).fillna(50)
idx['name'] = (idx.PLAYER_FIRST_NAME.fillna('') + ' ' + idx.PLAYER_LAST_NAME.fillna('')).str.strip()
idx['k'] = idx.name.map(norm)
# Nombres cortados en el conjunto de datos, o distintos de los de NBA.com: nombre completo -> nombre en NBA.com.
ALIAS = {'Micheal Ray': ('Micheal Ray Richardson', None), 'Nene Hilario': ('Nenê', 'Nene'), 'World B.': ('World B. Free', 'World Free'), 'Metta World': ('Metta World Peace', None),
         'Joe Barry': ('Joe Barry Carroll', None), 'Keith Van': ('Keith Van Horn', None), 'Nick Van': ('Nick Van Exel', None), 'Vinny Del': ('Vinny Del Negro', None),
         'Hot Rod': ('Hot Rod Williams', None), 'Danny Schayes': ('Danny Schayes', 'Dan Schayes'), 'Clarence Weatherspoon': ('Clarence Weatherspoon', 'Clar Weatherspoon'), 'Fat Lever': ('Fat Lever', 'Lafayette Lever')}
out, miss = [], []
for (name, born), d in s.groupby(['Player', 'born']):
    if len(d) < 3: continue
    b = d.sort_values('lvl', ascending=False).head(3); w = b.MP / b.MP.sum(); G = b.G.sum()
    lv = float((b.lvl * w).sum())
    if lv < 72: continue
    clean, look = ALIAS.get(name.replace('*', ''), (name.replace('*', ''), None))
    c = idx[idx.k == norm(look or clean)]
    c = c[(c.FROM_YEAR <= d.Year.min()) & (c.TO_YEAR >= d.Year.min() - 2)]
    if len(c) != 1 or not isinstance(c.HEIGHT.iloc[0], str): miss.append((clean, round(lv))); continue
    if c.TO_YEAR.iloc[0] >= 2023: continue            # siguen (o seguían) en activo: ya están en el juego
    ft, inch = c.HEIGHT.iloc[0].split('-'); cm = round((int(ft) * 12 + int(inch)) * 2.54)
    pos = d.groupby(d.Pos.str.split('-').str[0]).MP.sum().idxmax()
    if pos not in ('PG', 'SG', 'SF', 'PF', 'C'): continue
    out.append([clean, pos, cm, int(b.Year.min()), int(b.Year.max()), round(lv, 1), round(b.PTS.sum() / G, 1), round(b.TRB.sum() / G, 1), round(b.AST.sum() / G, 1)]
               + [int(round((b['p_' + k] * w).sum())) for k in feats])
out.sort(key=lambda r: -r[5])
cols = ['nombre', 'pos', 'cm', 'desde', 'hasta', 'nivel', 'pts', 'reb', 'ast'] + list(feats)
with open('src/data/historicos.ts', 'w') as f:
    f.write('/**\n * Jugadores históricos de la NBA (datos reales). Generado con scripts/historicos.py; no editar a mano.\n'
            ' * Estadísticas 1980-2017: Basketball-Reference (conjunto «NBA Players stats since 1950»). Altura: NBA.com.\n'
            ' * De cada uno, la media de sus tres mejores temporadas. «nivel» es el puesto que ocupaba en la liga esos años\n'
            ' * pasado a la escala del juego (estimación); los percentiles son frente a la liga de su época.\n'
            f' * Columnas: {", ".join(cols)}.\n */\n'
            "export const HIST_SOURCE = 'Basketball-Reference (1980-2017) y NBA.com';\n"
            'export const HIST: readonly (readonly (string | number)[])[] = [\n')
    for r in out: f.write(json.dumps([x.item() if hasattr(x, 'item') else x for x in r], ensure_ascii=False, separators=(',', ':')) + ',\n')
    f.write('];\n')
print(len(out), 'jugadores;', 'sin ficha:', len(miss), sorted(miss, key=lambda x: -x[1])[:25])
for r in out[:12] + out[150:154] + out[400:404] + out[-4:]: print(r)
