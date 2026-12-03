"""Page style and formatting helpers shared by build_report.py and build_comparison.py.

BASE_CSS holds the colour tokens (light and dark), type, layout, tables and the chart
pieces both pages use; each page adds its own rules after it."""
import html

BASE_CSS = """\
:root{--bg:#ffffff;--ink:#121212;--muted:#50575d;--rule:#d3d9dd;--panel:#e3ecf0;--red:#d0100a;--slate:#2e6f8e;--grey:#6b757c;--on-red:#ffffff;color-scheme:light}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#10191e;--ink:#eef1f3;--muted:#a7b2b9;--rule:#2c3b43;--panel:#17262e;--red:#ff5d52;--slate:#71b6d6;--grey:#93a0a8;--on-red:#10191e;color-scheme:dark}}
:root[data-theme="dark"]{--bg:#10191e;--ink:#eef1f3;--muted:#a7b2b9;--rule:#2c3b43;--panel:#17262e;--red:#ff5d52;--slate:#71b6d6;--grey:#93a0a8;--on-red:#10191e;color-scheme:dark}
*{box-sizing:border-box;min-width:0}
html,body{background:var(--bg)}
body{color:var(--ink);font:16px/1.6 Inter,system-ui,sans-serif;overflow-x:clip;margin:0}
.band{padding-block:clamp(24px,3.5vw,52px);padding-left:max(5vw,16px,env(safe-area-inset-left,0px));padding-right:max(5vw,16px,env(safe-area-inset-right,0px))}
.wrap{max-width:1240px;margin:0 auto}
.tab{display:inline-block;background:var(--red);color:var(--on-red);font-weight:600;font-size:14px;padding:4px 10px;margin-bottom:18px}
h1,h2,h3{font-family:"Source Serif 4",Georgia,serif;font-weight:600;letter-spacing:-.02em;line-height:1.1;margin:0;text-wrap:balance}
h1{font-size:clamp(30px,4.4vw,50px);max-width:27ch}
h2{font-size:clamp(23px,2.5vw,31px);margin:0 0 14px;max-width:36ch}
h3{font-size:19px;margin:26px 0 8px}
p{margin:0 0 14px;max-width:74ch}
.lede{font-size:18px;max-width:66ch;margin-top:16px}
.top{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:32px;align-items:end}
.figs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border-top:2px solid var(--ink)}
.fig1{padding:12px 12px 4px 0;border-right:1px solid var(--rule)}
.fig1+.fig1{padding-left:12px}
.fig1:last-child{border-right:0}
.fig1 b{display:block;font-family:"Source Serif 4",Georgia,serif;font-size:clamp(30px,3.4vw,44px);line-height:1;font-weight:600}
.fig1:first-child b{color:var(--red)}
.fig1 span{display:block;font-size:14px;color:var(--muted);margin-top:6px}
.chartbox{margin-top:30px;border-top:1px solid var(--ink);padding-top:12px}
.chartbox h3{margin-top:0}
.note{font-size:14px;color:var(--muted);max-width:92ch}
.ladder{margin-top:8px}
.lrow{display:grid;grid-template-columns:minmax(170px,270px) minmax(0,1fr) 92px 82px;gap:10px;align-items:center;padding:5px 0;border-bottom:1px solid var(--rule)}
.lhead{border-bottom:1px solid var(--ink);font-size:13px;color:var(--muted)}
.lname{font-size:15px}
.lead .lname{font-weight:600;color:var(--red)}
.ltrack{position:relative;height:22px}
.ltrack.axis{height:18px}
.ltrack.axis span,.dtrack.axis span{position:absolute;transform:translateX(-50%);font-size:13px;white-space:nowrap}
.ltrack.axis span:first-child,.dtrack.axis span:first-child{transform:none}
.ltrack.axis span:last-child,.dtrack.axis span:last-child{transform:translateX(-100%)}
.lbar{position:absolute;left:0;top:3px;bottom:3px;background:var(--grey)}
.lead .lbar{background:var(--red)}
.broad .lbar{background:var(--slate)}
.lci{position:absolute;top:10px;height:2px;background:var(--ink);opacity:.6}
.lval{position:absolute;top:0;margin-left:6px;font-size:14px;font-weight:600;white-space:nowrap;font-variant-numeric:tabular-nums}
.lnum{text-align:right;font-variant-numeric:tabular-nums;font-size:15px}
.dots{margin:6px 0 4px}
.drow{display:grid;grid-template-columns:minmax(140px,300px) minmax(0,1fr) repeat(3,76px);gap:8px;align-items:center;padding:4px 0;border-bottom:1px solid var(--rule)}
.dots.two .drow{grid-template-columns:minmax(80px,170px) minmax(0,1fr) repeat(2,62px)}
.dhead{border-bottom:1px solid var(--ink);font-size:13px;color:var(--muted)}
.dname{font-size:15px;line-height:1.3}
.dtrack{position:relative;height:20px;background:linear-gradient(var(--rule),var(--rule)) 0 50%/100% 1px no-repeat}
.dtrack.axis{background:none;height:18px}
.dot{position:absolute;top:4px;width:12px;height:12px;border-radius:50%;margin-left:-6px;border:2px solid var(--bg)}
.ci{position:absolute;top:9px;height:2px;opacity:.55}
.dv{text-align:right;font-variant-numeric:tabular-nums;font-size:14px}
.dhead .dv{font-size:12px;line-height:1.2}
.c1{color:var(--red)}.dot.c1,.ci.c1,.sw.c1{background:var(--red)}
.c2{color:var(--slate)}.dot.c2,.ci.c2,.sw.c2{background:var(--slate)}
.c3{color:var(--grey)}.dot.c3,.ci.c3,.sw.c3{background:var(--grey)}
.legend{display:flex;flex-wrap:wrap;gap:16px;font-size:14px;color:var(--muted);margin:6px 0;max-width:none}
.legend span{display:inline-flex;align-items:center;gap:6px}
.sw{display:inline-block;width:12px;height:12px;border-radius:50%}
.sw.line{width:18px;height:3px;border-radius:0}
.ci-sw{width:18px;height:2px;border-radius:0;background:var(--ink);opacity:.55}
.panels{display:grid;grid-template-columns:minmax(0,1fr);gap:0}
.grid2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px 40px}
.panel{background:var(--panel);padding:18px 20px;margin:18px 0}
.panel p:last-child{margin-bottom:0}
.scroll{overflow-x:auto;margin:10px 0 18px}
table{border-collapse:collapse;font-size:14px;width:100%}
th{text-align:left;font-weight:600;border-bottom:1px solid var(--ink);padding:6px 8px;vertical-align:bottom;font-size:13px}
td{border-bottom:1px solid var(--rule);padding:6px 8px;vertical-align:top}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}
td.n{white-space:nowrap}
table.wide{min-width:900px}
table.defs td:nth-child(3),table.defs td:nth-child(4){min-width:240px}
tr.sub td{font-weight:600;padding-top:16px;border-bottom:1px solid var(--ink)}
small{color:var(--muted);font-size:12px;font-weight:400}
.v-ok{color:var(--slate);font-weight:600}
.v-bad{color:var(--red);font-weight:600}
.v-mid{color:var(--muted);font-weight:600}
.fig{position:relative;height:340px;margin-top:8px}
.fig>svg{position:absolute;inset:0;width:100%;height:100%}
.fig text{font:13px Inter,system-ui,sans-serif;fill:var(--ink);paint-order:stroke;stroke:var(--bg);stroke-width:4px}
.sec{border-top:1px solid var(--rule)}
ol,ul{max-width:74ch;padding-left:22px;margin:0 0 14px}
li{margin-bottom:6px}
a{color:var(--slate)}
code{font-size:14px}
details{margin:8px 0 16px}
summary{cursor:pointer;font-weight:600;padding:6px 0}
.back{font-size:14px;margin:0 0 14px}
@media(max-width:900px){.top{grid-template-columns:minmax(0,1fr)}.grid2{grid-template-columns:minmax(0,1fr)}}
@media(max-width:600px){
.lrow{grid-template-columns:minmax(0,1fr) 58px 52px;row-gap:2px}.lrow .lname{grid-column:1/-1}.lhead .lname{display:none}
.drow{grid-template-columns:minmax(0,1fr) repeat(3,46px)}.dots.two .drow{grid-template-columns:minmax(0,1fr) repeat(2,50px)}
.drow .dname{grid-column:1/-1}.dhead .dname{display:none}.dtrack.axis span:nth-child(even){display:none}
.figs{grid-template-columns:minmax(0,1fr)}.fig1,.fig1+.fig1{border-right:0;border-bottom:1px solid var(--rule);padding-left:0}
table{font-size:13px}th,td{padding:6px 4px}
.stack thead{display:none}.stack tr{display:block;padding-block:10px;border-bottom:1px solid var(--rule)}
.stack td{display:block;border:0;padding:2px 0}.stack td::before{content:attr(data-l);display:block;font-size:12px;color:var(--muted)}
.stack td.n{display:flow-root}.stack td.n::before{float:left;max-width:72%;margin-right:12px;text-align:left;white-space:normal;padding-top:1px}}
"""


def e(s):
    return html.escape(str(s))


def p(x, d=1):
    return f"{100 * x:.{d}f}%"


def pn(x, d=1):
    return f"{100 * x:.{d}f}"


def usd(x):
    return f"${x:,.0f}"


def bn(x):
    return f"${x:,.0f} billion"


def table(head, rows, cls="", num_from=1, num_to=None):
    num_to = len(head) if num_to is None else num_to

    def isnum(i):
        return num_from <= i < num_to

    th = "".join(f'<th{" class=n" if isnum(i) else ""}>{h}</th>' for i, h in enumerate(head))
    body = ""
    for r in rows:
        body += "<tr>" + "".join(f'<td{" class=n" if isnum(i) else ""} data-l="{e(head[i])}">{c}</td>'
                                 for i, c in enumerate(r)) + "</tr>"
    return f'<div class="scroll"><table class="{cls}"><thead><tr>{th}</tr></thead><tbody>{body}</tbody></table></div>'
