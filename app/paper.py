"""纸质汇表：一键生成 A4 横向 PDF + 页面文字配置。

配置不使用 .env，而是独立配置文件 data/paper_config.json（可在页面弹窗中编辑保存，
作为各输入框的默认文字）。
"""
import io
import json
import re
from datetime import date, datetime, timedelta
from pathlib import Path

from reportlab.lib.pagesizes import A4, landscape
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

from . import config

# 楷体字体：优先使用随包分发的华文楷体（STKaiti.ttf）；缺失时回退内置宋体 CID
_FONT_FILE = Path(__file__).resolve().parent / "fonts" / "STKaiti.ttf"
try:
    if _FONT_FILE.exists():
        pdfmetrics.registerFont(TTFont("Kaiti", str(_FONT_FILE)))
        FONT = "Kaiti"
    else:
        pdfmetrics.registerFont(UnicodeCIDFont("STSong-Light"))
        FONT = "STSong-Light"
except Exception:
    try:
        pdfmetrics.registerFont(UnicodeCIDFont("STSong-Light"))
        FONT = "STSong-Light"
    except Exception:
        FONT = "Helvetica"

DEFAULT_CONFIG = {
    "left_top": "软件中心一周工作会议安排表",
    "title": "一周工作会议安排表",
    "week_text": "",          # 留空自动：2026年8月10日 — 8月16日
    "prepared_date": "",      # 留空自动当天
    "remark": "注：请提前10分钟入场；如时间、地点有变，请提前与主办方联系。",
    "footer_right": "制表人：＿＿＿＿　　审批人：＿＿＿＿",
}
CONFIG_FILE = config.DATA_DIR / "paper_config.json"


def load_config() -> dict:
    cfg = dict(DEFAULT_CONFIG)
    try:
        if CONFIG_FILE.exists():
            data = json.loads(CONFIG_FILE.read_text("utf-8"))
            if isinstance(data, dict):
                for k in DEFAULT_CONFIG:
                    if k in data:
                        cfg[k] = str(data[k])
    except Exception:
        pass
    return cfg


def save_config(cfg: dict) -> dict:
    clean = {k: str(cfg.get(k, DEFAULT_CONFIG[k]))[:500] for k in DEFAULT_CONFIG}
    CONFIG_FILE.parent.mkdir(parents=True, exist_ok=True)
    CONFIG_FILE.write_text(json.dumps(clean, ensure_ascii=False, indent=2), "utf-8")
    try:
        CONFIG_FILE.chmod(0o600)
    except OSError:
        pass
    return clean


# 中文避头尾规则（禁则处理）：行首禁则 + 行尾禁则，避免标点出现在不当位置
_NO_START = "。，、；：！？）》”』…—"     # 不能放在行首
_NO_END = "（《「『"                     # 不能放在行尾


def _wrap(text, max_w, fs):
    """按宽度近似换行：CJK 全角 ≈ fs，ASCII ≈ 0.55fs。
    仅碰到表格/文本边界才换行，并遵守避头尾规则（句号等不置于行首）。"""
    lines, cur, cw = [], "", 0.0
    for ch in str(text):
        w = fs if ord(ch) > 0x2E7F else fs * 0.55
        if cw + w > max_w and cur:
            if ch in _NO_START:
                # 句号等标点不得置于行首：并入当前行（允许略微超出，保持规则）
                lines.append(cur + ch)
                cur, cw = "", 0.0
                continue
            if cur[-1] in _NO_END:
                # 行尾不得是左括号：把该字符退到下一行开头
                lines.append(cur[:-1])
                cur, cw = cur[-1], (fs if ord(cur[-1]) > 0x2E7F else fs * 0.55)
            else:
                lines.append(cur)
                cur, cw = "", 0.0
        cur += ch
        cw += w
    if cur:
        lines.append(cur)
    return lines or [""]


def _fmt_week(start: date) -> str:
    end = start + timedelta(days=6)
    return f"{start.year}年{start.month}月{start.day}日 — {end.month}月{end.day}日"


def _fmt_pdf_time(t, t_end=None) -> str:
    """会议时间格式化为「08：00」或「08：00-09：00」（全角冒号，小时补零）。"""
    def one(s):
        if not s:
            return ""
        m = re.match(r"\s*(\d{1,2})\s*[:：]\s*(\d{1,2})", str(s).strip())
        return f"{int(m.group(1)):02d}：{m.group(2)}" if m else str(s).strip()
    start = one(t)
    end = one(t_end)
    return f"{start}-{end}" if (start and end) else (start or end)


def _text_width(text, fs):
    """按与 _wrap 一致的规则估算文本宽度。"""
    return sum(fs if ord(ch) > 0x2E7F else fs * 0.55 for ch in str(text))


def _fmt_cn_date(d: date) -> str:
    """2026年8月16日（无补零）。"""
    return f"{d.year}年{d.month}月{d.day}日"


def _emit_text(c, x, y, txt, size, align="left"):
    """绘制文本（楷体 + 粗体渲染模式 2：填充+描边）。
    居中/右对齐使用实际渲染宽度 stringWidth，保证与标题等精确对齐。"""
    if align == "right":
        x -= c.stringWidth(txt, FONT, size)
    elif align == "center":
        x -= c.stringWidth(txt, FONT, size) / 2
    t = c.beginText(x, y)
    t.setFont(FONT, size)
    t.setTextRenderMode(2)
    t.textOut(str(txt))
    c.drawText(t)


def build_pdf(week_id: str, entries, cfg: dict, week_note: str = "", flex_entries=None,
              copy_values: dict | None = None) -> bytes:
    """生成 A4 横向、单页纸质汇表 PDF。

    entries: 该周全部会议条目（含 day/period/time/time_end/title/location/
             participants/organizer 等字段）。
    flex_entries: 该周不定期会议（无日期/时间），渲染到表格底部全宽合并栏。
    week_note: 该周备注（并入左下角“备注”一并输出）。
    copy_values: 页面文案设置（ui_copy）合并后的值；表头/星期/不定期栏标题/
             备注前缀等固定文案随之变化（与网页显示共用同一份配置）。
    布局：左上角文字 / 居中主标题 / 周日期（左右括号）同行右侧制表日期 /
          时间|上午|下午 三列表格（行=周一~周日；表格内字体统一、按会议密度自动缩放字号，
          保证一页 A4 放下；单元格内容垂直居中；会议为单行连写，仅碰列宽边界才换行，
          主办单位单独一行右对齐）/ 底部全宽「不定期会议」合并栏（左右贯穿）/
          左下备注（含本周备注，与表格留出间距）/ 右下文字。
    """
    # 固定文案：优先取页面文案设置（ui_copy）的覆盖值，未设置/为空时用内置默认
    _cv = copy_values or {}

    def L(key, fallback):
        v = str(_cv.get(key) or "").strip()
        return v or fallback

    LBL_TIME = L("pdf.col_time_label", "时间")
    LBL_AM = L("home.period_am", "上午")
    LBL_PM = L("home.period_pm", "下午")
    LBL_FLEX = L("pdf.flex_section_title", "不定期会议")
    LBL_REMARK = L("home.remark_label", "备注：")
    LBL_PREPARED = L("pdf.prepared_suffix", "制表")
    WEEKDAY_KEYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
    buf = io.BytesIO()
    W, H = landscape(A4)            # 842 x 595 pt
    c = canvas.Canvas(buf, pagesize=(W, H))
    c.setTitle(cfg.get("title") or "一周工作会议安排表")
    # 全部文字加粗：填充 + 0.4pt 描边（渲染模式 2）
    c.setStrokeColorRGB(0, 0, 0)
    c.setLineWidth(0.4)

    week_start = datetime.strptime(week_id, "%Y-%m-%d").date()

    # ---------------- 页眉 ----------------
    # 左上角文字（放大很多）
    for i, line in enumerate(_wrap(cfg.get("left_top", ""), W - 60, 14)[:1]):
        _emit_text(c, 34, H - 42 - i * 17, line, 14)
    # 主标题（上移、加大）
    _emit_text(c, W / 2, H - 58, cfg.get("title", "") or "一周工作会议安排表", 24, "center")
    # 周日期：左右括号文本（非圆圈包裹）
    week_txt = cfg.get("week_text") or _fmt_week(week_start)
    _emit_text(c, W / 2, H - 92, f"（{week_txt}）", 14, "center")
    # 制表日期（右上角：右边缘距表格右边缘约 4 个空格）：「2026年8月16日制表」
    pd = cfg.get("prepared_date") or _fmt_cn_date(date.today())
    _emit_text(c, W - 54, H - 90, f"{pd}{LBL_PREPARED}", 14, "right")   # 右缘 W-34，再右移 2 空格(20pt)

    # ---------------- 表格（时间 | 上午 | 下午 × 周一~周日） ----------------
    ML, MR = 34, 34
    table_top = H - 110
    FLEX_BOT = 96                     # 底部「不定期会议」栏底边（固定）＝ 页脚备注区上沿
    hdr_h = 26
    cw0 = 92
    cw1 = (W - ML - MR - cw0) / 2
    col_x = [ML, ML + cw0, ML + cw0 + cw1]
    _WD_DEFAULTS = ("周一", "周二", "周三", "周四", "周五", "周六", "周日")
    weekdays = [L(f"home.day_{k}", d) for k, d in zip(WEEKDAY_KEYS, _WD_DEFAULTS)]

    # 会议格式化为 (描述文本, 主办) 二元组；主办与完整句子同行、仅主办右对齐
    def fmt_meeting(e):
        seg = "　　"                     # 每场会议前缩进 2 个空格
        label = str(e.get("label") or "").strip()
        if label:
            seg += f"（{label}）"        # 可选标记/字样，如（带报批）
        seg += _fmt_pdf_time(e.get("time"), e.get("time_end"))
        loc = str(e.get("location") or "").strip()
        title = str(e.get("title") or "").strip()
        parts = str(e.get("participants") or "").strip()
        if loc:
            seg += f"，{loc}"
        if title:
            seg += f"，{title}"
        if parts:
            parts = parts.rstrip("。！？；：，、")   # 去除自带尾部标点，避免“。。”双句号
            seg += f"。{parts}。"
        else:
            seg += "。"
        return seg, str(e.get("organizer") or "").strip()

    # 展开一个会议为待绘制行：正文按整格宽度换行（不为主办让位而强行缩短换行）。
    # 主办方：多行正文且最后一行放得下 → 与最后一行同行右对齐；
    #        正文只有一行（或最后一行放不下）→ 主办自动换到下一行右对齐。
    # inline=True（全宽不定期会议栏）：只要最后一行放得下，单行正文也同行右对齐。
    def meeting_lines(desc, org, w, fs, inline=False):
        lines = _wrap(desc, w - 8, fs) or [""]
        out = [(ln, None) for ln in lines]
        org_text = f"（{org}）" if org else ""
        if not org_text:
            return out
        fits = _text_width(lines[-1], fs) + _text_width(org_text, fs) + 10 <= w - 8
        if (inline or len(lines) > 1) and fits:
            out[-1] = (lines[-1], org_text)     # 主办与最后一行同行、仅主办右对齐
        else:
            out.append(("", org_text))          # 主办另起一行、右对齐
        return out

    def wrap_count(meetings, w, fs):
        n = 0
        for (desc, org) in meetings:
            n += len(meeting_lines(desc, org, w, fs))
        return max(n, 1)

    by_cell = {}
    for e in entries:
        by_cell.setdefault((e["day"], e["period"]), []).append(e)
    day_lines = {}
    for d in range(1, 8):
        am = sorted(by_cell.get((d, "am"), []), key=lambda e: (e["seq"], e["id"]))
        pm = sorted(by_cell.get((d, "pm"), []), key=lambda e: (e["seq"], e["id"]))
        day_lines[d] = ([fmt_meeting(m) for m in am], [fmt_meeting(m) for m in pm])

    # 不定期会议（无日期/时间）格式化：与主表会议同风格，仅不含时间
    def fmt_flex(e):
        seg = "　　"
        label = str(e.get("label") or "").strip()
        if label:
            seg += f"（{label}）"
        loc = str(e.get("location") or "").strip()
        title = str(e.get("title") or "").strip()
        parts = str(e.get("participants") or "").strip()
        if loc:
            seg += f"，{loc}"
        if title:
            seg += f"，{title}"
        if parts:
            parts = parts.rstrip("。！？；：，、")   # 去除自带尾部标点，避免“。。”双句号
            seg += f"。{parts}。"
        else:
            seg += "。"
        return seg, str(e.get("organizer") or "").strip()

    flex_meetings = [fmt_flex(f) for f in (flex_entries or [])]

    # 表格内字体统一，并按内容密度自动缩放（14→8pt），保证一页 A4 放得下
    # 不定期会议栏：底边固定 FLEX_BOT、向上增长，主表可用高度随之减少
    flex_w = W - ML - MR

    def total_height(fs):
        lead = fs * 1.25
        tot = 0
        for d in range(1, 8):
            am, pm = day_lines[d]
            n = max(wrap_count(am, cw1, fs), wrap_count(pm, cw1, fs), 1)
            tot += max(2 * fs * 1.25 + 10, n * lead + 12)
        return tot

    def flex_height(fs):
        """不定期会议栏高度：标签行 + 内容行（空时保留 1 行手写空间）+ 上下留白。
        全宽栏够宽，主办放得下就与正文同行（inline），不为主办多占一行。"""
        lead = fs * 1.25
        n = sum(len(meeting_lines(desc, org, flex_w, fs, inline=True))
                for desc, org in flex_meetings)
        return fs * 1.7 + max(n, 1) * lead + 10

    def table_avail(fs):
        return table_top - hdr_h - FLEX_BOT - flex_height(fs)

    fs_cell = next((fs for fs in (14, 13, 12, 11, 10, 9, 8.5, 8)
                    if total_height(fs) <= table_avail(fs)), 8.0)
    lead = fs_cell * 1.25
    avail = table_avail(fs_cell)

    # 行高按内容自适应（时间列需容纳「日期/周几」两行，设下限）
    MIN_ROW = 2 * fs_cell * 1.25 + 10
    needs = {}
    for d in range(1, 8):
        am, pm = day_lines[d]
        n = max(wrap_count(am, cw1, fs_cell), wrap_count(pm, cw1, fs_cell), 1)
        needs[d] = max(MIN_ROW, n * lead + 12)
    total_need = sum(needs.values())
    if total_need <= avail:
        extra = (avail - total_need) / 7
        heights = {d: needs[d] + extra for d in range(1, 8)}
    else:
        scale = avail / total_need
        heights = {d: max(MIN_ROW, needs[d] * scale) for d in range(1, 8)}

    # 表头（与表格统一字号）
    for (xi, wd, label) in ((col_x[0], cw0, LBL_TIME), (col_x[1], cw1, LBL_AM),
                            (col_x[2], cw1, LBL_PM)):
        _emit_text(c, xi + wd / 2, table_top - hdr_h / 2 - 4, label, fs_cell, "center")

    # 单元格内容：整体垂直居中；距底边留 ≥5pt（字形不贴线）
    def draw_cell(x, y_top, h, w, meetings):
        block = wrap_count(meetings, w, fs_cell) * lead
        y = y_top - max(0.0, (h - block) / 2) - lead
        for (desc, org) in meetings:
            for (ln, org_text) in meeting_lines(desc, org, w, fs_cell):
                if y <= y_top - h + 5:
                    return
                if ln:
                    _emit_text(c, x + 4, y, ln, fs_cell)
                if org_text:                       # 主办：同行右对齐或单独一行右对齐
                    _emit_text(c, x + w - 4, y, org_text, fs_cell, "right")
                y -= lead

    # 数据行（逐日）
    y_cursor = table_top - hdr_h
    for day in range(1, 8):
        d = week_start + timedelta(days=day - 1)
        h = heights[day]
        y_top, y_bot = y_cursor, y_cursor - h
        am, pm = day_lines[day]
        # 时间列「日期 / 周几」：垂直居中（统一字号）
        lb_lead = fs_cell * 1.2
        cy = (y_top + y_bot) / 2
        _emit_text(c, ML + cw0 / 2, cy + lb_lead * 0.42, f"{d.month}月{d.day}日", fs_cell, "center")
        _emit_text(c, ML + cw0 / 2, cy - lb_lead * 0.58, weekdays[day - 1], fs_cell, "center")
        draw_cell(col_x[1], y_top, h, cw1, am)
        draw_cell(col_x[2], y_top, h, cw1, pm)
        y_cursor = y_bot

    # 网格线（底边按实际行高之和定位）
    c.setLineWidth(0.7)
    ys = [table_top]
    cur = table_top - hdr_h
    ys.append(cur)
    for day in range(1, 8):
        cur -= heights[day]
        ys.append(cur)
    bottom = ys[-1]
    for y in ys:
        c.line(ML, y, W - MR, y)
    for x in col_x + [W - MR]:
        c.line(x, table_top, x, bottom)

    # ---------------- 不定期会议（表格底部全宽合并栏，左右贯穿） ----------------
    c.setLineWidth(0.7)
    c.rect(ML, FLEX_BOT, W - ML - MR, bottom - FLEX_BOT)
    c.setLineWidth(0.4)
    _emit_text(c, ML + 6, bottom - fs_cell * 0.8 - 6, LBL_FLEX, fs_cell)
    y = bottom - fs_cell * 1.7 - lead
    for (desc, org) in flex_meetings:
        for (ln, org_text) in meeting_lines(desc, org, flex_w, fs_cell, inline=True):
            if y <= FLEX_BOT + 5:
                break
            if ln:
                _emit_text(c, ML + 6, y, ln, fs_cell)
            if org_text:                       # 主办：同行右对齐或单独一行右对齐
                _emit_text(c, W - MR - 6, y, org_text, fs_cell, "right")
            y -= lead

    # ---------------- 页脚（左下备注：锚定不定期会议栏下沿；右下文字：大幅下移并放大） ----------------
    c.setLineWidth(0.4)
    remark_x = 34 + 48                          # 右移约 6 个空格
    rlines = _wrap(str(cfg.get("remark", "")), W - 360, 10.5)[:2]   # 只显示生成时输入的备注
    yf = FLEX_BOT - 13                          # 左下备注：较不定期会议栏下沿再下移一点
    _emit_text(c, remark_x, yf, LBL_REMARK + (rlines[0] if rlines else ""), 10.5)
    for i, ln in enumerate(rlines[1:], start=1):
        _emit_text(c, remark_x + 24, yf - 13 * i, ln, 10.5)
    fr = str(cfg.get("footer_right", ""))
    # 右下文字：上边沿与不定期会议栏下沿保持一个换行的距离（基线 = FLEX_BOT - 行距 - 字高）
    _emit_text(c, W - 34, FLEX_BOT - 28, fr, 14, "right")

    c.showPage()
    c.save()
    return buf.getvalue()
