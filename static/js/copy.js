/* 基础界面文案：默认值 + 服务端覆盖 + 管理员编辑。 */
import API from './api.js?v=10';
import { closeModal, esc, openModal, toast } from './ui.js?v=10';

/* 与服务端固定目录一致；前端直接使用 catalog 的 snake_case key。 */
export const DEFAULT_COPY = Object.freeze({
  'home.document_title': '软件中心 · 一周工作会议安排',
  'home.page_title': '软件中心 · 一周工作会议安排',
  'home.flex_title': '不定期会议（未定日期）',
  'home.flex_hint': '无固定日期/时间的会议',
  'home.note_title': '本周备注',
  'home.footer_main': '软件中心一周工作会议安排系统 · 局域网内服务 · 数据每 30 秒自动同步',
  'home.footer_stats': '统计页',
  'home.day_mon': '周一',
  'home.day_tue': '周二',
  'home.day_wed': '周三',
  'home.day_thu': '周四',
  'home.day_fri': '周五',
  'home.day_sat': '周六',
  'home.day_sun': '周日',
  'home.date_label': '日期',
  'home.today_title': '今日安排',
  'home.period_am': '上午',
  'home.period_pm': '下午',
  'home.today_badge': '今天',
  'home.today_empty': '今日暂无会议安排',
  'home.prepared_by_label': '制表人',
  'home.prepared_by_empty': '（未填写）',
  'home.last_edited_label': '最近编辑',
  'home.historical_readonly': '历史周 · 只读',
  'home.period_counts': '上午 {am} 场 · 下午 {pm} 场',
  'home.empty': '无',
  'home.no_meetings': '无会议',
  'home.flex_empty': '本周暂无不定期会议',
  'home.remark_label': '备注：',
  'home.organizer_suffix': '主办',
  'home.organizer_label': '主办',
  'home.note_placeholder': '填写本周备注（任意文本）',
  'home.prepared_by_placeholder': '填写制表人姓名',
  'home.note_empty': '（本周暂无备注）',
  'home.prepared_by_unset': '未填写',
  'home.edit_mode_hint': '编辑模式：点击卡片修改，点击“添加会议”新增，保存后自动生成修改记录',
  'home.revisions_title': '修改记录',
  'home.revisions_empty': '暂无修改记录',
  'home.revisions_truncated': '已显示最近 1000 条修改记录（更早记录请通过导出/备份查看）',
  'home.revisions_hour_summary': '{count} 次修改 · 点击展开',
  'home.revision_action_create': '新增',
  'home.revision_action_update': '修改',
  'home.revision_action_delete': '删除',
  'home.revision_action_note': '备注',
  'home.revision_action_prepared_by': '制表人',
  'home.revision_action_revert': '回滚',
  'home.revision_action_init': '初始化',
  'home.revision_action_inherit': '继承',
  'home.revision_diff_title': '修订 #{id} · 差异详情',
  'home.revision_empty_value': '（空）',
  'home.revision_no_diff': '无字段级差异（如顺序调整）',
  'home.revision_revert_confirm': '回滚后本周安排将恢复为该修订时的状态，并生成新的修改记录。确定回滚？',
  'home.date_range': '{start} 至 {end}',
  'home.date_display': '{year}年{month}月{day}日',
  'home.today_heading': '今日安排 · {date}（{day}）',
  'home.error_load_failed': '加载失败：{message}',
  'home.load_failed': '加载失败',
  'home.service_unavailable': '服务不可用',
  'home.pdf_view_title': '纸质汇表 · 全屏查看',
  'home.pdf_view_hint': '始终横向展示 · 双指捏合缩放',
  'home.pdf_frame_title': '纸质汇表 PDF 全屏查看',
  'home.dirty_confirm': '当前有未保存的备注/制表人修改，离开将丢失。是否放弃修改并继续？',
  'home.logout_done': '已退出登录',
  'home.login_title': '登录后编辑',
  'home.username_label': '用户名',
  'home.password_label': '密码',
  'home.login_hint': '仅制表人员需要登录；查看本周安排无需登录。',
  'home.login_success': '登录成功',
  'home.sync_refreshing': '数据已同步到服务器，正在刷新…',
  'home.note_saved': '备注与制表人已保存',
  'home.meeting_updated': '会议已更新',
  'home.meeting_added': '会议已添加',
  'home.flex_updated': '不定期会议已更新',
  'home.flex_added': '不定期会议已添加',
  'home.flex_delete_title': '删除不定期会议',
  'home.delete_title': '删除会议',
  'home.delete_confirm': '确定删除「{title}」吗？',
  'home.delete_entry_confirm': '确定删除「{entry}」这条安排吗？',
  'home.delete_revision_hint': '删除后将生成一条修改记录，可随时在“修改记录”中回滚恢复。',
  'home.deleted': '已删除',
  'home.reverted': '已回滚',
  'home.quick_location_label': '开会地点',
  'home.quick_org_unit_label': '主办单位',
  'home.quick_org_person_label': '主办人',
  'home.quick_participants_label': '参与人员',
  'home.quick_label_label': '标记',
  'home.quick_no_match': '无匹配项',
  'home.quick_empty': '暂无常用项',
  'home.quick_manage_title': '管理常用{label}',
  'home.quick_manage_hint': '这些常用项会显示在所有编辑者的输入下拉中，便于快速选择（可随时增删）。',
  'home.quick_new_placeholder': '新增常用{label}',
  'home.quick_delete_title': '删除该项',
  'home.quick_deleted': '已删除',
  'home.quick_added': '已添加',
  'home.quick_input_required': '请输入内容',
  'home.quick_saved': '已收藏：{value}',
  'home.entry_weekday': '星期',
  'home.entry_period': '时段（按时间自动分配）',
  'home.entry_time': '开会时间',
  'home.entry_time_hint': '（选择或自定义，12:00 前为上午、之后为下午）',
  'home.entry_time_placeholder': '请选择时间…',
  'home.entry_time_custom': '自定义时间…',
  'home.entry_time_example': '例如：8:30-9:30 或 8:00',
  'home.entry_end_time': '预期结束时间（选填）',
  'home.entry_end_empty': '未填写',
  'home.entry_end_custom': '自定义…',
  'home.entry_end_example': '例如：9:30',
  'home.entry_label': '标记 / 字样（选填，显示在时间前，如：带报批）',
  'home.entry_label_placeholder': '如：带报批（会议需提前报批时填写）',
  'home.entry_title': '会议标题',
  'home.entry_title_placeholder': '例如：周安全形势分析会',
  'home.entry_location': '开会地点（多处用顿号隔开）',
  'home.entry_location_placeholder': '例如：武汉值班室、三楼会议室',
  'home.entry_participants': '参与人员 / 单位（多个请用顿号、隔开）',
  'home.entry_participants_placeholder': '例如：二部、三部参加；中心首长、部门领导参加（科室领导陪同）',
  'home.entry_org_unit': '主办单位',
  'home.entry_org_unit_placeholder': '例如：参谋部',
  'home.entry_org_person': '主办人',
  'home.entry_org_person_placeholder': '例如：王五',
  'home.entry_remark': '备注（内容请写在此处）',
  'home.entry_remark_placeholder': '会议议题与内容要点、补充说明等，如：部署本周重点工作，请提前 10 分钟入场',
  'home.entry_flex_hint': '不定期会议不标定日期与时间，仅记录会议信息（待定事项、临时安排等）；标题必填；地点/参与人员/主办分类填写便于长期统计与词云分析。',
  'home.entry_schedule_hint': '填写规范：时间从下拉选择（或自定义 24 小时制，如 8:00 / 8:30-9:30），以 12:00 为分界自动归入上午/下午（晚上并入下午）；标题/备注写明会议议题与要点；地点多处用顿号分隔；主办分“主办单位 + 主办人”填写（至少填单位）。分类填写便于长期统计与词云分析。',
  'home.entry_add_flex_title': '新增不定期会议',
  'home.entry_edit_flex_title': '编辑不定期会议',
  'home.entry_add_title': '新增会议',
  'home.entry_edit_title': '编辑会议',
  'home.entry_required_title': '请填写会议标题',
  'home.entry_time_required': '开会时间不能为空',
  'home.entry_time_invalid': '时间格式建议：8:00 或 8:30-9:30（24 小时制）',
  'home.entry_end_invalid': '预期结束时间格式建议：9:30（24 小时制）',
  'home.entry_end_order': '预期结束时间必须晚于开会时间',
  'home.entry_location_required': '请填写开会地点',
  'home.entry_organizer_required': '请填写主办单位（或主办人）',
  'home.entry_detail_flex_title': '不定期会议详情',
  'home.entry_detail_title': '会议详情 · {day}{period} {time}',
  'home.entry_detail_empty': '（无内容）',
  'home.entry_detail_title_label': '会议标题',
  'home.entry_detail_label': '标记 / 字样',
  'home.entry_detail_location': '开会地点',
  'home.entry_detail_participants': '参与人员 / 单位',
  'home.entry_detail_org_unit': '主办单位',
  'home.entry_detail_org_person': '主办人',
  'home.entry_detail_remark': '备注',
  'home.quick_add': '收藏“{value}”',
  'home.quick_manage': '管理常用{label}…',
  'stats.document_title': '统计 · 软件中心一周工作会议安排',
  'stats.page_title': '会议统计',
  'stats.overview_title': '总览',
  'stats.overview_hint': '主办格式如“参谋部王五主办”，多地点按顿号分别统计',
  'stats.range_label': '统计范围',
  'stats.range_start_title': '起始日期',
  'stats.range_end_title': '结束日期',
  'stats.range_separator': '至',
  'stats.heatmap_year': '{year} 年',
  'stats.query_start_label': '起始日期',
  'stats.query_end_label': '结束日期',
  'stats.query_period_label': '时段',
  'stats.query_all': '全部',
  'stats.query_person_label': '主办人',
  'stats.query_unit_label': '主办单位',
  'stats.query_location_label': '地点',
  'stats.query_participants_label': '参与方',
  'stats.query_keyword_label': '关键词（标题/备注）',
  'stats.query_min_duration_label': '时长 ≥（分钟）',
  'stats.heatmap_title': '会议热力图（按日期 · 全年）',
  'stats.trend_title': '每周会议场次趋势（当前统计范围）',
  'stats.query_title': '细粒度查询（主办人/单位/地点/参与/关键词 + 时间范围）',
  'stats.summary_title': '总览（折叠，点击展开）',
  'stats.charts_title': '详细图表（折叠，点击展开）',
  'stats.wordcloud_title': '词云（参与单位 · 主办部门/姓名 · 地点）',
  'stats.footer_main': '软件中心一周工作会议安排系统 · 统计页（点击分类标题展开/折叠）',
  'stats.footer_link': '返回本周安排',
  'stats.range_error': '起始日期不能晚于结束日期',
  'stats.range_required': '请选择日期范围',
  'stats.range_info': '统计区间：{start} ~ {end}',
  'stats.loading': '（加载中…）',
  'stats.load_failed': '（加载失败）',
  'stats.load_error': '加载统计失败（{status}）',
  'stats.query_range_error': '查询起始日期不能晚于结束日期',
  'stats.query_result_count': '共 {total} 条',
  'stats.query_result_hint': '（点击任一条查看详情；下方为限定范围内的统计）',
  'stats.query_empty': '无匹配结果',
  'stats.query_no_title': '（无标题）',
  'stats.query_location': '📍 {location}',
  'stats.query_organizer': '主办：{organizer}',
  'stats.query_participants': '参与：{participants}',
  'stats.card_total_label': '📊 会议总场次',
  'stats.card_total_weeks': '共 {weeks} 个有数据的周',
  'stats.card_avg_label': '📅 周均场次',
  'stats.card_avg_sub': '平均每周场次',
  'stats.card_hour_label': '⏰ 最忙时段',
  'stats.card_hour_value': '{hour}:00 左右',
  'stats.card_hour_sub': '会议最集中的时段',
  'stats.card_org_label': '🏆 主办最多',
  'stats.card_org_sub': '主办次数最多',
  'stats.card_loc_label': '📍 最常用地点',
  'stats.card_loc_sub': '使用最频繁的地点',
  'stats.card_ampm_label': '☀️/🌙 上下午分布',
  'stats.card_ampm_sub': '上午 {am} · 下午 {pm}',
  'stats.card_duration_label': '⏱ 平均会议时长',
  'stats.card_duration_value': '{minutes} 分钟',
  'stats.card_duration_sub': '共 {total} 场 · 最短 {min} / 最长 {max} 分钟',
  'stats.chart_trend_title': '每周会议场次趋势',
  'stats.chart_query_trend_title': '周趋势',
  'stats.chart_times_title': '开会时间分布',
  'stats.chart_ampm_title': '上下午占比',
  'stats.chart_workday_title': '工作日分布',
  'stats.chart_org_title': '主办人 Top（部门+姓名）',
  'stats.chart_location_title': '会议地点 Top（多地点分别统计）',
  'stats.chart_participant_title': '参与单位/人员 Top',
  'stats.chart_department_title': '部门出现次数',
  'stats.chart_end_time_title': '预期结束时间分布',
  'stats.chart_duration_title': '会议时长分布',
  'stats.chart_duration_unit_title': '主办单位平均时长 Top',
  'stats.chart_query_org_title': '主办人 Top',
  'stats.chart_query_unit_title': '主办单位 Top',
  'stats.chart_query_location_title': '地点 Top',
  'stats.chart_query_participant_title': '参与 Top',
  'stats.axis_count': '场次',
  'stats.axis_meeting_count': '会议场次',
  'stats.axis_week': '周',
  'stats.axis_hour': '小时',
  'stats.axis_weekday': '星期',
  'stats.axis_duration': '时长',
  'stats.axis_end_hour': '结束小时',
  'stats.axis_avg_duration': '平均时长(分钟)',
  'stats.legend_morning': '上午',
  'stats.legend_afternoon': '下午',
  'stats.weekday_mon': '周一',
  'stats.weekday_tue': '周二',
  'stats.weekday_wed': '周三',
  'stats.weekday_thu': '周四',
  'stats.weekday_fri': '周五',
  'stats.weekday_sat': '周六',
  'stats.weekday_sun': '周日',
  'stats.query_matched_label': '📊 匹配场次',
  'stats.query_matched_total': '共 {total} 条（统计基于已返回 {count} 条）',
  'stats.query_matched_weeks': '共 {weeks} 个有数据的周',
  'stats.query_weekly_avg_label': '📅 周均场次',
  'stats.query_weeks': '{weeks} 周',
  'stats.query_busiest_label': '⏰ 最忙时段',
  'stats.query_occurrences': '{count} 场',
  'stats.query_top_org_label': '🏆 主办最多',
  'stats.query_times': '{count} 次',
  'stats.query_top_location_label': '📍 最常用地点',
  'stats.query_ampm_label': '☀️/🌙 上下午',
  'stats.query_duration_label': '⏱ 平均时长',
  'stats.query_duration_count': '{count} 场有时长',
  'stats.query_chart_trend': '📈 周趋势（查询范围）',
  'stats.query_chart_times': '⏰ 开会时间分布',
  'stats.query_chart_ampm': '☀️/🌙 上下午占比',
  'stats.query_chart_workday': '🗓 工作日分布',
  'stats.query_chart_end_time': '⏰ 预期结束时间分布',
  'stats.duration_bucket_30': '≤30分',
  'stats.duration_bucket_60': '30-60分',
  'stats.duration_bucket_90': '60-90分',
  'stats.duration_bucket_120': '90-120分',
  'stats.duration_bucket_180': '2-3小时',
  'stats.duration_bucket_over_180': '>3小时',
  'stats.heatmap_month': '{month}月',
  'stats.heatmap_cell_title': '{date} · {count} 场会议',
  'stats.heatmap_legend': '{year} 年 · 单日最多 {max} 场 · 颜色越深会议越多（悬停查看日期）',
  'stats.heatmap_less': '少',
  'stats.heatmap_more': '多',
  'paper.export_title': '导出纸质汇表 PDF',
  'paper.left_top_label': '左上角文字',
  'paper.left_top_placeholder': '左上角单位 / 说明',
  'paper.title_label': '正标题',
  'paper.title_placeholder': '正标题',
  'paper.week_label': '周日期（留空自动）',
  'paper.date_label': '制表日期（留空自动今天）',
  'paper.remark_label': '左下角备注',
  'paper.remark_placeholder': '备注内容',
  'paper.footer_label': '右下角文字',
  'paper.footer_placeholder': '如：制表人：＿＿＿　审批人：＿＿＿',
  'paper.export_hint': '文字默认保存在配置文件 data/paper_config.json（非 .env）；此处修改后「生成 PDF」会自动保存为下次默认值（需登录）。',
  'paper.title_required': '请填写正标题',
  'paper.generated_mobile': 'PDF 已生成，可捏合缩放查看',
  'paper.generated_download': 'PDF 已生成，请查收下载',
  'paper.json_import_title': '导入 JSON（导出文件导回）',
  'paper.json_file_label': '选择 JSON 文件（.json）',
  'paper.json_paste_label': '或直接粘贴 JSON（整周数据）',
  'paper.json_placeholder': '{"id":"2026-08-10","note":"…","prepared_by":"…","entries":[…]}',
  'paper.json_hint': '格式参照「导出 JSON」：id 为周一日期、entries 为会议数组；导入覆盖该周全部会议并生成一条修改记录（不改变当前周）。',
  'paper.file_read': '已读取 {name}（{size} 字节），请点击「解析并导入」',
  'paper.file_read_error': '读取文件失败：{message}',
  'paper.content_required': '请先选择文件或粘贴内容',
  'paper.import_success': '已导入 {imported} 场会议 → 周 {week}',
  'paper.import_failed': '导入失败',
  'paper.csv_import_title': '导入 CSV（Excel 填表导回）',
  'paper.csv_file_label': '选择 CSV 文件',
  'paper.csv_paste_label': '或直接粘贴 CSV 文本（含表头）',
  'paper.csv_placeholder': '日期,星期,时段,序号,开会时间,预期结束时间,会议标题,主要内容,开会地点,参与人员,主办单位,主办人,主办,备注',
  'paper.csv_hint': '格式参照「导出 CSV」：同一周内的日期，缺列可留空；导入会覆盖该周全部会议并生成一条修改记录。',
  'pdf.col_time_label': '时间',
  'pdf.flex_section_title': '不定期会议',
  'pdf.prepared_suffix': '制表',
  'transfer.title': '二维码跨网同步（QR 传输）',
  'transfer.library_load_failed': '{src} 加载失败',
  'transfer.library_unavailable': '无法加载 {src}',
  'transfer.week_label': '要发送的周（按周选择）',
  'transfer.week_option': '周 {week}（{start_month}/{start_day} ~ {end_month}/{end_day}）',
  'transfer.fps_label': '帧率（每秒切换）',
  'transfer.fps_1': '1 帧/秒（更稳）',
  'transfer.fps_2': '2 帧/秒',
  'transfer.fps_3': '3 帧/秒（推荐）',
  'transfer.fps_5': '5 帧/秒',
  'transfer.fps_8': '8 帧/秒',
  'transfer.fps_10': '10 帧/秒（更快）',
  'transfer.send_placeholder': '点击「开始发送」生成二维码帧',
  'transfer.send_initial_status': '—',
  'transfer.send_hint': '接收方打开「接收」页扫码即可；跨网系（双方网络不通）时此方式可完成数据传播。帧率越高对方收齐越快，但单帧可读时间越短。',
  'transfer.recv_initial_status': '未开始接收',
  'transfer.camera_hint': '（摄像头需 HTTPS 或本机访问；也可用下方粘贴方式）',
  'transfer.paste_label': '手动粘贴（发送方点「复制文本」，或逐行粘贴二维码帧文本）',
  'transfer.paste_placeholder': '可粘贴：完整 JSON（从发送方"复制文本"得到）\n或每行一条二维码帧（WQR1|...）',
  'transfer.copy_success': '已复制整周数据（{size} KB）',
  'transfer.week_required': '请先选择周',
  'transfer.encode_too_large': '数据过大，无法编码为二维码',
  'transfer.frame_alt': '二维码帧',
  'transfer.send_status': '帧 {frame} / {total} · {fps} 帧/秒 · 数据 {count} 场会议 · 约 {seconds}s/轮',
  'transfer.camera_unsupported': '当前环境不支持摄像头（需 HTTPS 或本机访问）',
  'transfer.scanning_status': '正在扫描…对准发送方屏幕上的二维码',
  'transfer.camera_open_failed': '无法打开摄像头：{message}',
  'transfer.recv_status': '已接收 {got} / {total} 帧',
  'transfer.recv_complete_suffix': ' · 全部收齐，点击「解析并同步到服务器」',
  'transfer.frame_incomplete': '帧不完整：已收 {got}/{total}',
  'transfer.scan_check_failed': '扫码数据校验失败',
  'transfer.invalid_json': '粘贴的 JSON 无效',
  'transfer.crc_failed': '校验失败（数据损坏）',
  'transfer.frame_incomplete_short': '帧不完整',
  'transfer.data_required': '请先扫码或粘贴数据',
  'transfer.invalid_data': '数据格式不正确',
  'transfer.sync_flex_suffix': ' · 不定期 {flex} 场',
  'transfer.sync_success': '同步成功：周 {week} · {count} 场会议{flex_suffix} · 已设为当前周',
});

let copy = { ...DEFAULT_COPY };
let ready = false;

/** HTML 转义 helper；动态文案进入 innerHTML 前必须经过此函数。 */
export function escapeCopy(value) { return esc(value); }
export const copyEsc = escapeCopy;

/** 返回文案并替换 {name} / {{name}} 占位符；值始终按纯文本处理。 */
export function t(key, vars = {}, fallback = undefined) {
  let text = copy[key] ?? DEFAULT_COPY[key] ?? fallback ?? key;
  return String(text).replace(/\{\{?\s*([\w.-]+)\s*\}?\}/g, (_, name) => String(vars[name] ?? ''));
}

export function getCopy() { return { ...copy }; }

function dispatchCopyChange() {
  window.dispatchEvent(new CustomEvent('copychange', { detail: getCopy() }));
}

function applyAttr(el, spec, fallbackKey) {
  if (!spec) return;
  for (const pair of spec.split(',').map(x => x.trim()).filter(Boolean)) {
    const cut = pair.search(/[:=]/);
    const attr = (cut >= 0 ? pair.slice(0, cut) : pair).trim();
    const key = (cut >= 0 ? pair.slice(cut + 1) : fallbackKey || '').trim();
    if (attr && key) el.setAttribute(attr, t(key));
  }
}

/** 应用 data-copy 文本，以及 data-copy-attr 指定的 placeholder/title 等安全属性。 */
export function applyStaticCopy(data = copy) {
  copy = { ...DEFAULT_COPY, ...(data?.values || data?.copy || data || {}) };
  document.querySelectorAll('[data-copy]').forEach((el) => {
    const key = el.getAttribute('data-copy');
    if (key) el.textContent = t(key);
    applyAttr(el, el.getAttribute('data-copy-attr'), key);
  });
  document.querySelectorAll('[data-copy-attr]:not([data-copy])').forEach((el) => {
    applyAttr(el, el.getAttribute('data-copy-attr'), null);
  });
  const titleKey = location.pathname === '/stats' ? 'stats.document_title' : 'home.document_title';
  if (copy[titleKey]) document.title = t(titleKey);
  ready = true;
  dispatchCopyChange();
  refreshCopyAdminVisibility();
  return getCopy();
}

/** 调用方可传入用户对象控制入口显示；默认读取现有登录态。 */
export function refreshCopyAdminVisibility(user = API.user()) {
  const button = document.getElementById('btn-copy-settings');
  if (button) button.style.display = user?.role === 'admin' ? '' : 'none';
}

function fieldHTML(field) {
  const value = copy[field.key] ?? field.value ?? field.default ?? '';
  const control = field.multiline
    ? `<textarea class="field" data-copy-field="${esc(field.key)}" rows="3">${escapeCopy(value)}</textarea>`
    : `<input class="field" data-copy-field="${esc(field.key)}" value="${escapeCopy(value)}">`;
  return `<div class="form-item" style="margin-bottom:12px"><label>${escapeCopy(field.label || field.key)}</label>${control}</div>`;
}

async function openCopySettings() {
  if (API.user()?.role !== 'admin') return;
  const bd = openModal('界面文案设置',
    '<div class="copy-settings-body"><div class="hint">仅调整基础静态文案；动态会议内容和功能按钮不在此处修改。</div><div id="copy-fields">加载中…</div></div>',
    '<button class="btn" data-copy-reset>恢复默认</button><button class="btn" data-cancel>取消</button><button class="btn primary" data-copy-save>保存</button>');
  bd.querySelector('[data-cancel]').onclick = () => closeModal(bd);
  const fieldsEl = bd.querySelector('#copy-fields');
  try {
    const result = await API.get('/api/ui-copy/catalog');
    const fields = Array.isArray(result.fields) ? result.fields : result.groups?.flatMap(g => g.fields || []) || [];
    fieldsEl.innerHTML = fields.map(fieldHTML).join('') || '<p class="hint">暂无可编辑文案。</p>';
    const reset = new Set();
    bd.querySelectorAll('[data-copy-field]').forEach((el) => {
      el.addEventListener('input', () => reset.delete(el.dataset.copyField));
    });
    bd.querySelector('[data-copy-reset]').onclick = () => {
      reset.clear();
      fields.forEach((field) => reset.add(field.key));
      bd.querySelectorAll('[data-copy-field]').forEach((el) => {
        const field = fields.find(item => item.key === el.dataset.copyField);
        el.value = field?.default ?? '';
      });
    };
    bd.querySelector('[data-copy-save]').onclick = async () => {
      const values = {};
      bd.querySelectorAll('[data-copy-field]').forEach((el) => {
        if (!reset.has(el.dataset.copyField)) values[el.dataset.copyField] = el.value;
      });
      const save = bd.querySelector('[data-copy-save]');
      save.disabled = true;
      try {
        const result = await API.put('/api/ui-copy', { values, reset_keys: [...reset] });
        applyStaticCopy(result);
        closeModal(bd);
        toast('界面文案已保存');
      } catch (err) {
        toast(err.message || '保存失败', 'err');
        save.disabled = false;
      }
    };
  } catch (err) {
    fieldsEl.textContent = `加载字段失败：${err.message}`;
  }
}

function bind() {
  const button = document.getElementById('btn-copy-settings');
  if (button) button.onclick = openCopySettings;
  refreshCopyAdminVisibility();
  window.addEventListener('authchange', () => refreshCopyAdminVisibility());
}

export const copyReady = (async () => {
  applyStaticCopy();
  try { return applyStaticCopy(await API.get('/api/ui-copy')); }
  catch {
    if (!ready) applyStaticCopy(DEFAULT_COPY);
    return getCopy();
  }
})();

bind();

