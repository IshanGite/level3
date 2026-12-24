# Archivo (SIL Open Font License 1.1) at one width, with fixed-width figures as the default digits.
import sys
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
src, out, width = sys.argv[1], sys.argv[2], float(sys.argv[3])
f = TTFont(src)
print([a.axisTag+":"+str((a.minValue,a.maxValue)) for a in f["fvar"].axes], sorted({r.FeatureTag for r in f["GSUB"].table.FeatureList.FeatureRecord}))
swap = {}
g = f["GSUB"].table
for r in g.FeatureList.FeatureRecord:
    if r.FeatureTag in ("tnum",):
        for i in r.Feature.LookupListIndex:
            for st in g.LookupList.Lookup[i].SubTable:
                st = getattr(st, "ExtSubTable", st)
                swap.update(getattr(st, "mapping", {}))
print(swap)
for t in f["cmap"].tables:
    for c, n in list(t.cmap.items()):
        if n in swap: t.cmap[c] = swap[n]
f = instancer.instantiateVariableFont(f, {"wdth": width, "wght": (400, 700)})
f.flavor = "woff2"; f.save(out)
h=f["hmtx"]; cm=f.getBestCmap(); print({c:h[cm[ord(c)]][0] for c in "0123456789.,-−+$%×" if ord(c) in cm})
print([hex(ord(c)) for c in "▲▼■◆●→↓↑✓✕…×−≥≤∞·–’" if ord(c) not in cm])
