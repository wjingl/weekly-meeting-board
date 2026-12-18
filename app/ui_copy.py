"""固定白名单的界面文案目录与 settings 持久化辅助函数。

文案覆盖值只存放在 ``settings`` 表的 ``ui_copy.`` 命名空间中。
本模块不读取请求内容之外的 HTML，也不把管理员输入当作模板执行；返回给
前端的值应配合 ``textContent`` 使用。
"""
from __future__ import annotations

import hashlib
import json
import re
import unicodedata
from typing import Any, Mapping

from . import db


SCHEMA_VERSION = 1
SETTING_PREFIX = "ui_copy."

# 目录是代码内固定白名单。这里只放固定显示文案，不包含按钮文字、动态数据、
# 权限错误详情、用户输入或数据交换协议字段。
_CATALOG_ROWS = (
    # 与前端 static/js/copy.js 及静态 HTML 共用 snake_case key；按钮、图标、路由和动态数据不纳入。
    ("home.document_title", "软件中心 · 一周工作会议安排", "主页", "主页浏览器标题", "single", 200),
    ("home.page_title", "软件中心 · 一周工作会议安排", "主页", "主页主标题", "single", 200),
    ("home.flex_title", "不定期会议（未定日期）", "主页", "不定期会议标题", "single", 200),
    ("home.flex_hint", "无固定日期/时间的会议", "主页", "不定期会议提示", "single", 200),
    ("home.note_title", "本周备注", "主页", "本周备注标题", "single", 100),
    ("home.footer_main", "软件中心一周工作会议安排系统 · 局域网内服务 · 数据每 30 秒自动同步", "主页", "主页页脚说明", "single", 300),
    ("home.footer_stats", "统计页", "主页", "主页统计链接文字", "single", 100),
    ("home.date_label", "日期", "主页", "日期表头", "single", 100),
    ("home.date_range", "{start} 至 {end}", "主页", "周日期范围", "single", 100),
    ("home.day_mon", "周一", "主页", "周一名称", "single", 50),
    ("home.day_tue", "周二", "主页", "周二名称", "single", 50),
    ("home.day_wed", "周三", "主页", "周三名称", "single", 50),
    ("home.day_thu", "周四", "主页", "周四名称", "single", 50),
    ("home.day_fri", "周五", "主页", "周五名称", "single", 50),
    ("home.day_sat", "周六", "主页", "周六名称", "single", 50),
    ("home.day_sun", "周日", "主页", "周日名称", "single", 50),
    ("home.date_display", "{year}年{month}月{day}日", "主页", "日期显示格式", "single", 100),
    ("home.today_heading", "今日安排 · {date}（{day}）", "主页", "今日安排标题格式", "single", 200),
    ("home.today_title", "今日安排", "主页", "今日安排标题", "single", 100),
    ("home.period_am", "上午", "主页", "上午时段", "single", 100),
    ("home.period_pm", "下午", "主页", "下午时段", "single", 100),
    ("home.today_badge", "今天", "主页", "今天标签", "single", 100),
    ("home.today_empty", "今日暂无会议安排", "主页", "今日安排空态", "single", 200),
    ("home.prepared_by_label", "制表人", "主页", "制表人标签", "single", 100),
    ("home.prepared_by_empty", "（未填写）", "主页", "制表人空态", "single", 100),
    ("home.last_edited_label", "最近编辑", "主页", "最近编辑标签", "single", 100),
    ("home.historical_readonly", "历史周 · 只读", "主页", "历史周只读提示", "single", 100),
    ("home.period_counts", "上午 {am} 场 · 下午 {pm} 场", "主页", "移动端时段统计", "single", 200),
    ("home.empty", "无", "主页", "时段空态", "single", 50),
    ("home.no_meetings", "无会议", "主页", "无会议空态", "single", 100),
    ("home.flex_empty", "本周暂无不定期会议", "主页", "不定期会议空态", "single", 200),
    ("home.remark_label", "备注：", "主页", "备注标签", "single", 100),
    ("home.organizer_label", "主办", "主页", "主办标签", "single", 50),
    ("home.organizer_suffix", "主办", "主页", "主办后缀", "single", 50),
    ("home.note_placeholder", "填写本周备注（任意文本）", "主页", "备注输入提示", "single", 200),
    ("home.prepared_by_placeholder", "填写制表人姓名", "主页", "制表人输入提示", "single", 100),
    ("home.note_empty", "（本周暂无备注）", "主页", "备注空态", "single", 100),
    ("home.prepared_by_unset", "未填写", "主页", "制表人未填写", "single", 100),
    ("home.edit_mode_hint", "编辑模式：点击卡片修改，点击“添加会议”新增，保存后自动生成修改记录", "主页", "编辑模式提示", "single", 300),
    ("home.revisions_title", "修改记录", "主页", "修订记录标题", "single", 100),
    ("home.revisions_empty", "暂无修改记录", "主页", "修订记录空态", "single", 100),
    ("home.revisions_truncated", "已显示最近 1000 条修改记录（更早记录请通过导出/备份查看）", "主页", "修订记录截断提示", "single", 300),
    ("home.revisions_hour_summary", "{count} 次修改 · 点击展开", "主页", "修订记录分组提示", "single", 100),
    ("home.revision_action_create", "新增", "主页", "修订新增动作", "single", 50),
    ("home.revision_action_update", "修改", "主页", "修订修改动作", "single", 50),
    ("home.revision_action_delete", "删除", "主页", "修订删除动作", "single", 50),
    ("home.revision_action_note", "备注", "主页", "修订备注动作", "single", 50),
    ("home.revision_action_prepared_by", "制表人", "主页", "修订制表人动作", "single", 100),
    ("home.revision_action_revert", "回滚", "主页", "修订回滚动作", "single", 50),
    ("home.revision_action_init", "初始化", "主页", "修订初始化动作", "single", 50),
    ("home.revision_action_inherit", "继承", "主页", "修订继承动作", "single", 50),
    ("home.revision_diff_title", "修订 #{id} · 差异详情", "主页", "修订差异标题", "single", 100),
    ("home.revision_empty_value", "（空）", "主页", "修订空值", "single", 50),
    ("home.revision_no_diff", "无字段级差异（如顺序调整）", "主页", "修订无差异提示", "single", 100),
    ("home.revision_revert_confirm", "回滚后本周安排将恢复为该修订时的状态，并生成新的修改记录。确定回滚？", "主页", "修订回滚确认提示", "single", 300),
    ("home.error_load_failed", "加载失败：{message}", "主页", "加载失败提示", "single", 300),
    ("home.load_failed", "加载失败", "主页", "加载失败空态", "single", 100),
    ("home.service_unavailable", "服务不可用", "主页", "服务不可用提示", "single", 100),
    ("home.pdf_view_title", "纸质汇表 · 全屏查看", "主页", "PDF 查看标题", "single", 200),
    ("home.pdf_view_hint", "始终横向展示 · 双指捏合缩放", "主页", "PDF 查看提示", "single", 200),
    ("home.pdf_frame_title", "纸质汇表 PDF 全屏查看", "主页", "PDF 查看器标题", "single", 200),
    ("home.dirty_confirm", "当前有未保存的备注/制表人修改，离开将丢失。是否放弃修改并继续？", "主页", "未保存修改提示", "single", 300),
    ("home.login_title", "登录后编辑", "主页", "登录标题", "single", 100),
    ("home.username_label", "用户名", "主页", "用户名标签", "single", 50),
    ("home.password_label", "密码", "主页", "密码标签", "single", 50),
    ("home.login_hint", "仅制表人员需要登录；查看本周安排无需登录。", "主页", "登录提示", "single", 200),
    ("home.login_success", "登录成功", "主页", "登录成功提示", "single", 100),
    ("home.logout_done", "已退出登录", "主页", "退出登录提示", "single", 100),
    ("home.sync_refreshing", "数据已同步到服务器，正在刷新…", "主页", "同步刷新提示", "single", 200),
    ("home.note_saved", "备注与制表人已保存", "主页", "备注保存提示", "single", 100),
    ("home.meeting_updated", "会议已更新", "主页", "会议更新提示", "single", 100),
    ("home.meeting_added", "会议已添加", "主页", "会议添加提示", "single", 100),
    ("home.flex_updated", "不定期会议已更新", "主页", "不定期会议更新提示", "single", 100),
    ("home.flex_added", "不定期会议已添加", "主页", "不定期会议添加提示", "single", 100),
    ("home.flex_delete_title", "删除不定期会议", "主页", "删除不定期会议标题", "single", 100),
    ("home.delete_title", "删除会议", "主页", "删除会议标题", "single", 100),
    ("home.delete_confirm", "确定删除「{title}」吗？", "主页", "删除确认提示", "single", 200),
    ("home.delete_entry_confirm", "确定删除「{entry}」这条安排吗？", "主页", "删除安排确认提示", "single", 300),
    ("home.delete_revision_hint", "删除后将生成一条修改记录，可随时在“修改记录”中回滚恢复。", "主页", "删除修订提示", "single", 300),
    ("home.deleted", "已删除", "主页", "删除成功提示", "single", 100),
    ("home.reverted", "已回滚", "主页", "回滚成功提示", "single", 100),
    ("home.quick_add", "收藏“{value}”", "主页", "快捷选项收藏按钮", "single", 200),
    ("home.quick_location_label", "开会地点", "主页", "快捷选项地点标签", "single", 100),
    ("home.quick_org_unit_label", "主办单位", "主页", "快捷选项主办单位标签", "single", 100),
    ("home.quick_org_person_label", "主办人", "主页", "快捷选项主办人标签", "single", 100),
    ("home.quick_participants_label", "参与人员", "主页", "快捷选项参与人员标签", "single", 100),
    ("home.quick_label_label", "标记", "主页", "快捷选项标记标签", "single", 100),
    ("home.quick_no_match", "无匹配项", "主页", "快捷选项无匹配提示", "single", 100),
    ("home.quick_empty", "暂无常用项", "主页", "快捷选项空态", "single", 100),
    ("home.quick_manage", "管理常用{label}…", "主页", "快捷选项管理按钮", "single", 200),
    ("home.quick_manage_title", "管理常用{label}", "主页", "快捷选项管理标题", "single", 200),
    ("home.quick_manage_hint", "这些常用项会显示在所有编辑者的输入下拉中，便于快速选择（可随时增删）。", "主页", "快捷选项管理说明", "single", 300),
    ("home.quick_new_placeholder", "新增常用{label}", "主页", "快捷选项新增提示", "single", 200),
    ("home.quick_delete_title", "删除该项", "主页", "快捷选项删除标题", "single", 100),
    ("home.quick_deleted", "已删除", "主页", "快捷选项删除提示", "single", 100),
    ("home.quick_added", "已添加", "主页", "快捷选项添加提示", "single", 100),
    ("home.quick_input_required", "请输入内容", "主页", "快捷选项输入校验", "single", 100),
    ("home.quick_saved", "已收藏：{value}", "主页", "快捷选项收藏提示", "single", 200),
    ("home.entry_weekday", "星期", "主页", "会议星期标签", "single", 100),
    ("home.entry_period", "时段（按时间自动分配）", "主页", "会议时段标签", "single", 200),
    ("home.entry_time", "开会时间", "主页", "会议时间标签", "single", 100),
    ("home.entry_time_hint", "（选择或自定义，12:00 前为上午、之后为下午）", "主页", "会议时间说明", "single", 300),
    ("home.entry_time_placeholder", "请选择时间…", "主页", "会议时间选择提示", "single", 100),
    ("home.entry_time_custom", "自定义时间…", "主页", "会议自定义时间选项", "single", 100),
    ("home.entry_time_example", "例如：8:30-9:30 或 8:00", "主页", "会议时间输入示例", "single", 200),
    ("home.entry_end_time", "预期结束时间（选填）", "主页", "会议结束时间标签", "single", 200),
    ("home.entry_end_empty", "未填写", "主页", "会议结束时间空值", "single", 100),
    ("home.entry_end_custom", "自定义…", "主页", "会议自定义结束时间选项", "single", 100),
    ("home.entry_end_example", "例如：9:30", "主页", "会议结束时间示例", "single", 100),
    ("home.entry_label", "标记 / 字样（选填，显示在时间前，如：带报批）", "主页", "会议标记标签", "single", 300),
    ("home.entry_label_placeholder", "如：带报批（会议需提前报批时填写）", "主页", "会议标记输入提示", "single", 300),
    ("home.entry_title", "会议标题", "主页", "会议标题标签", "single", 100),
    ("home.entry_title_placeholder", "例如：周安全形势分析会", "主页", "会议标题输入提示", "single", 200),
    ("home.entry_location", "开会地点（多处用顿号隔开）", "主页", "会议地点标签", "single", 200),
    ("home.entry_location_placeholder", "例如：武汉值班室、三楼会议室", "主页", "会议地点输入提示", "single", 200),
    ("home.entry_participants", "参与人员 / 单位（多个请用顿号、隔开）", "主页", "会议参与人员标签", "single", 300),
    ("home.entry_participants_placeholder", "例如：二部、三部参加；中心首长、部门领导参加（科室领导陪同）", "主页", "会议参与人员输入提示", "single", 500),
    ("home.entry_org_unit", "主办单位", "主页", "会议主办单位标签", "single", 100),
    ("home.entry_org_unit_placeholder", "例如：参谋部", "主页", "会议主办单位输入提示", "single", 100),
    ("home.entry_org_person", "主办人", "主页", "会议主办人标签", "single", 100),
    ("home.entry_org_person_placeholder", "例如：王五", "主页", "会议主办人输入提示", "single", 100),
    ("home.entry_remark", "备注（内容请写在此处）", "主页", "会议备注标签", "single", 200),
    ("home.entry_remark_placeholder", "会议议题与内容要点、补充说明等，如：部署本周重点工作，请提前 10 分钟入场", "主页", "会议备注输入提示", "single", 500),
    ("home.entry_flex_hint", "不定期会议不标定日期与时间，仅记录会议信息（待定事项、临时安排等）；标题必填；地点/参与人员/主办分类填写便于长期统计与词云分析。", "主页", "不定期会议填写说明", "single", 500),
    ("home.entry_schedule_hint", "填写规范：时间从下拉选择（或自定义 24 小时制，如 8:00 / 8:30-9:30），以 12:00 为分界自动归入上午/下午（晚上并入下午）；标题/备注写明会议议题与要点；地点多处用顿号分隔；主办分“主办单位 + 主办人”填写（至少填单位）。分类填写便于长期统计与词云分析。", "主页", "定期会议填写说明", "single", 700),
    ("home.entry_add_flex_title", "新增不定期会议", "主页", "新增不定期会议标题", "single", 100),
    ("home.entry_edit_flex_title", "编辑不定期会议", "主页", "编辑不定期会议标题", "single", 100),
    ("home.entry_add_title", "新增会议", "主页", "新增会议标题", "single", 100),
    ("home.entry_edit_title", "编辑会议", "主页", "编辑会议标题", "single", 100),
    ("home.entry_required_title", "请填写会议标题", "主页", "会议标题校验", "single", 100),
    ("home.entry_time_required", "开会时间不能为空", "主页", "会议时间校验", "single", 100),
    ("home.entry_time_invalid", "时间格式建议：8:00 或 8:30-9:30（24 小时制）", "主页", "会议时间格式校验", "single", 300),
    ("home.entry_end_invalid", "预期结束时间格式建议：9:30（24 小时制）", "主页", "会议结束时间格式校验", "single", 200),
    ("home.entry_end_order", "预期结束时间必须晚于开会时间", "主页", "会议结束时间顺序校验", "single", 200),
    ("home.entry_location_required", "请填写开会地点", "主页", "会议地点校验", "single", 100),
    ("home.entry_organizer_required", "请填写主办单位（或主办人）", "主页", "会议主办校验", "single", 200),
    ("home.entry_detail_flex_title", "不定期会议详情", "主页", "不定期会议详情标题", "single", 100),
    ("home.entry_detail_title", "会议详情 · {day}{period} {time}", "主页", "会议详情标题格式", "single", 200),
    ("home.entry_detail_empty", "（无内容）", "主页", "会议详情空态", "single", 100),
    ("home.entry_detail_title_label", "会议标题", "主页", "会议详情标题字段", "single", 100),
    ("home.entry_detail_label", "标记 / 字样", "主页", "会议详情标记字段", "single", 100),
    ("home.entry_detail_location", "开会地点", "主页", "会议详情地点字段", "single", 100),
    ("home.entry_detail_participants", "参与人员 / 单位", "主页", "会议详情参与字段", "single", 200),
    ("home.entry_detail_org_unit", "主办单位", "主页", "会议详情主办单位字段", "single", 100),
    ("home.entry_detail_org_person", "主办人", "主页", "会议详情主办人字段", "single", 100),
    ("home.entry_detail_remark", "备注", "主页", "会议详情备注字段", "single", 100),
    ("stats.document_title", "统计 · 软件中心一周工作会议安排", "统计", "统计页浏览器标题", "single", 200),
    ("stats.page_title", "会议统计", "统计", "统计页主标题", "single", 200),
    ("stats.overview_title", "总览", "统计", "统计概览标题", "single", 100),
    ("stats.overview_hint", "主办格式如“参谋部王五主办”，多地点按顿号分别统计", "统计", "统计概览提示", "multi", 500),
    ("stats.range_label", "统计范围", "统计", "统计范围标签", "single", 100),
    ("stats.range_start_title", "起始日期", "统计", "统计范围起始日期标题", "single", 100),
    ("stats.range_end_title", "结束日期", "统计", "统计范围结束日期标题", "single", 100),
    ("stats.range_separator", "至", "统计", "统计范围日期分隔符", "single", 50),
    ("stats.heatmap_year", "{year} 年", "统计", "热力图年份", "single", 100),
    ("stats.query_start_label", "起始日期", "统计", "查询起始日期标签", "single", 100),
    ("stats.query_end_label", "结束日期", "统计", "查询结束日期标签", "single", 100),
    ("stats.query_period_label", "时段", "统计", "查询时段标签", "single", 100),
    ("stats.query_all", "全部", "统计", "查询全部选项", "single", 100),
    ("stats.query_person_label", "主办人", "统计", "查询主办人标签", "single", 100),
    ("stats.query_unit_label", "主办单位", "统计", "查询主办单位标签", "single", 100),
    ("stats.query_location_label", "地点", "统计", "查询地点标签", "single", 100),
    ("stats.query_participants_label", "参与方", "统计", "查询参与方标签", "single", 100),
    ("stats.query_keyword_label", "关键词（标题/备注）", "统计", "查询关键词标签", "single", 200),
    ("stats.query_min_duration_label", "时长 ≥（分钟）", "统计", "查询最小时长标签", "single", 100),
    ("stats.heatmap_title", "会议热力图（按日期 · 全年）", "统计", "会议热力图标题", "single", 300),
    ("stats.trend_title", "每周会议场次趋势（当前统计范围）", "统计", "会议趋势标题", "single", 300),
    ("stats.query_title", "细粒度查询（主办人/单位/地点/参与/关键词 + 时间范围）", "统计", "细粒度查询标题", "single", 500),
    ("stats.summary_title", "总览（折叠，点击展开）", "统计", "统计总览区标题", "single", 200),
    ("stats.charts_title", "详细图表（折叠，点击展开）", "统计", "详细图表区标题", "single", 200),
    ("stats.wordcloud_title", "词云（参与单位 · 主办部门/姓名 · 地点）", "统计", "词云区标题", "single", 300),
    ("stats.footer_main", "软件中心一周工作会议安排系统 · 统计页（点击分类标题展开/折叠）", "统计", "统计页页脚说明", "single", 300),
    ("stats.footer_link", "返回本周安排", "统计", "统计页返回链接文字", "single", 100),
    ("stats.range_error", "起始日期不能晚于结束日期", "统计", "统计范围错误", "single", 100),
    ("stats.range_required", "请选择日期范围", "统计", "统计范围必填错误", "single", 100),
    ("stats.range_info", "统计区间：{start} ~ {end}", "统计", "统计范围信息", "single", 200),
    ("stats.loading", "（加载中…）", "统计", "统计加载状态", "single", 100),
    ("stats.load_failed", "（加载失败）", "统计", "统计加载失败状态", "single", 100),
    ("stats.load_error", "加载统计失败（{status}）", "统计", "统计加载错误", "single", 100),
    ("stats.query_range_error", "查询起始日期不能晚于结束日期", "统计", "查询范围错误", "single", 100),
    ("stats.query_result_count", "共 {total} 条", "统计", "查询结果数量", "single", 100),
    ("stats.query_result_hint", "（点击任一条查看详情；下方为限定范围内的统计）", "统计", "查询结果提示", "single", 300),
    ("stats.query_empty", "无匹配结果", "统计", "查询无结果提示", "single", 100),
    ("stats.query_no_title", "（无标题）", "统计", "查询条目无标题", "single", 100),
    ("stats.query_location", "📍 {location}", "统计", "查询条目地点", "single", 200),
    ("stats.query_organizer", "主办：{organizer}", "统计", "查询条目主办人", "single", 200),
    ("stats.query_participants", "参与：{participants}", "统计", "查询条目参与者", "single", 300),
    ("stats.card_total_label", "📊 会议总场次", "统计", "总览总场次卡片标题", "single", 100),
    ("stats.card_total_weeks", "共 {weeks} 个有数据的周", "统计", "总览总场次卡片说明", "single", 200),
    ("stats.card_avg_label", "📅 周均场次", "统计", "总览周均卡片标题", "single", 100),
    ("stats.card_avg_sub", "平均每周场次", "统计", "总览周均卡片说明", "single", 100),
    ("stats.card_hour_label", "⏰ 最忙时段", "统计", "总览最忙时段卡片标题", "single", 100),
    ("stats.card_hour_value", "{hour}:00 左右", "统计", "总览最忙时段数值", "single", 100),
    ("stats.card_hour_sub", "会议最集中的时段", "统计", "总览最忙时段卡片说明", "single", 100),
    ("stats.card_org_label", "🏆 主办最多", "统计", "总览主办卡片标题", "single", 100),
    ("stats.card_org_sub", "主办次数最多", "统计", "总览主办卡片说明", "single", 100),
    ("stats.card_loc_label", "📍 最常用地点", "统计", "总览地点卡片标题", "single", 100),
    ("stats.card_loc_sub", "使用最频繁的地点", "统计", "总览地点卡片说明", "single", 100),
    ("stats.card_ampm_label", "☀️/🌙 上下午分布", "统计", "总览上下午卡片标题", "single", 100),
    ("stats.card_ampm_sub", "上午 {am} · 下午 {pm}", "统计", "总览上下午卡片说明", "single", 200),
    ("stats.card_duration_label", "⏱ 平均会议时长", "统计", "总览时长卡片标题", "single", 100),
    ("stats.card_duration_value", "{minutes} 分钟", "统计", "总览时长卡片数值", "single", 100),
    ("stats.card_duration_sub", "共 {total} 场 · 最短 {min} / 最长 {max} 分钟", "统计", "总览时长卡片说明", "single", 300),
    ("stats.chart_trend_title", "每周会议场次趋势", "统计", "趋势图标题", "single", 200),
    ("stats.chart_query_trend_title", "周趋势", "统计", "查询趋势图标题", "single", 100),
    ("stats.chart_times_title", "开会时间分布", "统计", "开会时间图标题", "single", 100),
    ("stats.chart_ampm_title", "上下午占比", "统计", "上下午图标题", "single", 100),
    ("stats.chart_workday_title", "工作日分布", "统计", "工作日图标题", "single", 100),
    ("stats.chart_org_title", "主办人 Top（部门+姓名）", "统计", "主办人图标题", "single", 200),
    ("stats.chart_location_title", "会议地点 Top（多地点分别统计）", "统计", "地点图标题", "single", 300),
    ("stats.chart_participant_title", "参与单位/人员 Top", "统计", "参与图标题", "single", 200),
    ("stats.chart_department_title", "部门出现次数", "统计", "部门图标题", "single", 100),
    ("stats.chart_end_time_title", "预期结束时间分布", "统计", "结束时间图标题", "single", 200),
    ("stats.chart_duration_title", "会议时长分布", "统计", "时长图标题", "single", 100),
    ("stats.chart_duration_unit_title", "主办单位平均时长 Top", "统计", "单位时长图标题", "single", 200),
    ("stats.chart_query_org_title", "主办人 Top", "统计", "查询主办人图标题", "single", 100),
    ("stats.chart_query_unit_title", "主办单位 Top", "统计", "查询主办单位图标题", "single", 100),
    ("stats.chart_query_location_title", "地点 Top", "统计", "查询地点图标题", "single", 100),
    ("stats.chart_query_participant_title", "参与 Top", "统计", "查询参与图标题", "single", 100),
    ("stats.axis_count", "场次", "统计", "图表场次数轴", "single", 100),
    ("stats.axis_meeting_count", "会议场次", "统计", "图表会议场次数轴", "single", 100),
    ("stats.axis_week", "周", "统计", "图表周轴", "single", 100),
    ("stats.axis_hour", "小时", "统计", "图表小时轴", "single", 100),
    ("stats.axis_weekday", "星期", "统计", "图表星期轴", "single", 100),
    ("stats.axis_duration", "时长", "统计", "图表时长轴", "single", 100),
    ("stats.axis_end_hour", "结束小时", "统计", "图表结束小时轴", "single", 100),
    ("stats.axis_avg_duration", "平均时长(分钟)", "统计", "图表平均时长轴", "single", 100),
    ("stats.legend_morning", "上午", "统计", "上午图例", "single", 100),
    ("stats.legend_afternoon", "下午", "统计", "下午图例", "single", 100),
    ("stats.weekday_mon", "周一", "统计", "星期一", "single", 100),
    ("stats.weekday_tue", "周二", "统计", "星期二", "single", 100),
    ("stats.weekday_wed", "周三", "统计", "星期三", "single", 100),
    ("stats.weekday_thu", "周四", "统计", "星期四", "single", 100),
    ("stats.weekday_fri", "周五", "统计", "星期五", "single", 100),
    ("stats.weekday_sat", "周六", "统计", "星期六", "single", 100),
    ("stats.weekday_sun", "周日", "统计", "星期日", "single", 100),
    ("stats.query_matched_label", "📊 匹配场次", "统计", "查询匹配场次标题", "single", 100),
    ("stats.query_matched_total", "共 {total} 条（统计基于已返回 {count} 条）", "统计", "查询匹配场次总数说明", "single", 300),
    ("stats.query_matched_weeks", "共 {weeks} 个有数据的周", "统计", "查询匹配场次周数说明", "single", 200),
    ("stats.query_weekly_avg_label", "📅 周均场次", "统计", "查询周均标题", "single", 100),
    ("stats.query_weeks", "{weeks} 周", "统计", "查询周数", "single", 100),
    ("stats.query_busiest_label", "⏰ 最忙时段", "统计", "查询最忙时段标题", "single", 100),
    ("stats.query_occurrences", "{count} 场", "统计", "查询场次数", "single", 100),
    ("stats.query_top_org_label", "🏆 主办最多", "统计", "查询主办标题", "single", 100),
    ("stats.query_times", "{count} 次", "统计", "查询次数", "single", 100),
    ("stats.query_top_location_label", "📍 最常用地点", "统计", "查询地点标题", "single", 100),
    ("stats.query_ampm_label", "☀️/🌙 上下午", "统计", "查询上下午标题", "single", 100),
    ("stats.query_duration_label", "⏱ 平均时长", "统计", "查询平均时长标题", "single", 100),
    ("stats.query_duration_count", "{count} 场有时长", "统计", "查询时长数量说明", "single", 100),
    ("stats.query_chart_trend", "📈 周趋势（查询范围）", "统计", "查询周趋势标题", "single", 200),
    ("stats.query_chart_times", "⏰ 开会时间分布", "统计", "查询开会时间标题", "single", 100),
    ("stats.query_chart_ampm", "☀️/🌙 上下午占比", "统计", "查询上下午标题", "single", 100),
    ("stats.query_chart_workday", "🗓 工作日分布", "统计", "查询工作日标题", "single", 100),
    ("stats.query_chart_end_time", "⏰ 预期结束时间分布", "统计", "查询结束时间标题", "single", 200),
    ("stats.duration_bucket_30", "≤30分", "统计", "时长区间三十分钟", "single", 100),
    ("stats.duration_bucket_60", "30-60分", "统计", "时长区间六十分钟", "single", 100),
    ("stats.duration_bucket_90", "60-90分", "统计", "时长区间九十分钟", "single", 100),
    ("stats.duration_bucket_120", "90-120分", "统计", "时长区间一百二十分钟", "single", 100),
    ("stats.duration_bucket_180", "2-3小时", "统计", "时长区间三小时", "single", 100),
    ("stats.duration_bucket_over_180", ">3小时", "统计", "时长区间三小时以上", "single", 100),
    ("stats.heatmap_month", "{month}月", "统计", "热力图月份", "single", 100),
    ("stats.heatmap_cell_title", "{date} · {count} 场会议", "统计", "热力图单元格提示", "single", 200),
    ("stats.heatmap_legend", "{year} 年 · 单日最多 {max} 场 · 颜色越深会议越多（悬停查看日期）", "统计", "热力图图例说明", "single", 300),
    ("stats.heatmap_less", "少", "统计", "热力图少图例", "single", 100),
    ("stats.heatmap_more", "多", "统计", "热力图多图例", "single", 100),
    ("paper.export_title", "导出纸质汇表 PDF", "纸质汇表", "PDF 导出弹窗标题", "single", 200),
    ("paper.left_top_label", "左上角文字", "纸质汇表", "左上角文字标签", "single", 100),
    ("paper.left_top_placeholder", "左上角单位 / 说明", "纸质汇表", "左上角文字提示", "single", 200),
    ("paper.title_label", "正标题", "纸质汇表", "正标题标签", "single", 100),
    ("paper.title_placeholder", "正标题", "纸质汇表", "正标题输入提示", "single", 100),
    ("paper.week_label", "周日期（留空自动）", "纸质汇表", "周日期标签", "single", 150),
    ("paper.date_label", "制表日期（留空自动今天）", "纸质汇表", "制表日期标签", "single", 200),
    ("paper.remark_label", "左下角备注", "纸质汇表", "备注标签", "single", 100),
    ("paper.remark_placeholder", "备注内容", "纸质汇表", "备注输入提示", "single", 100),
    ("paper.footer_label", "右下角文字", "纸质汇表", "右下角文字标签", "single", 100),
    ("paper.footer_placeholder", "如：制表人：＿＿＿　审批人：＿＿＿", "纸质汇表", "右下角文字提示", "single", 200),
    ("paper.export_hint", "文字默认保存在配置文件 data/paper_config.json（非 .env）；此处修改后「生成 PDF」会自动保存为下次默认值（需登录）。", "纸质汇表", "PDF 导出说明", "single", 500),
    ("paper.title_required", "请填写正标题", "纸质汇表", "正标题必填提示", "single", 100),
    ("paper.generated_mobile", "PDF 已生成，可捏合缩放查看", "纸质汇表", "移动端生成提示", "single", 150),
    ("paper.generated_download", "PDF 已生成，请查收下载", "纸质汇表", "下载生成提示", "single", 150),
    ("paper.json_import_title", "导入 JSON（导出文件导回）", "纸质汇表", "JSON 导入弹窗标题", "single", 200),
    ("paper.json_file_label", "选择 JSON 文件（.json）", "纸质汇表", "JSON 文件标签", "single", 150),
    ("paper.json_paste_label", "或直接粘贴 JSON（整周数据）", "纸质汇表", "JSON 粘贴标签", "single", 200),
    ("paper.json_placeholder", '{"id":"2026-08-10","note":"…","prepared_by":"…","entries":[…]}', "纸质汇表", "JSON 输入提示", "single", 500),
    ("paper.json_hint", "格式参照「导出 JSON」：id 为周一日期、entries 为会议数组；导入覆盖该周全部会议并生成一条修改记录（不改变当前周）。", "纸质汇表", "JSON 导入说明", "single", 500),
    ("paper.file_read", "已读取 {name}（{size} 字节），请点击「解析并导入」", "纸质汇表", "文件读取提示", "single", 300),
    ("paper.file_read_error", "读取文件失败：{message}", "纸质汇表", "文件读取错误", "single", 200),
    ("paper.content_required", "请先选择文件或粘贴内容", "纸质汇表", "导入内容必填提示", "single", 200),
    ("paper.import_success", "已导入 {imported} 场会议 → 周 {week}", "纸质汇表", "导入成功提示", "single", 300),
    ("paper.import_failed", "导入失败", "纸质汇表", "导入失败提示", "single", 100),
    ("paper.csv_import_title", "导入 CSV（Excel 填表导回）", "纸质汇表", "CSV 导入弹窗标题", "single", 200),
    ("paper.csv_file_label", "选择 CSV 文件", "纸质汇表", "CSV 文件标签", "single", 100),
    ("paper.csv_paste_label", "或直接粘贴 CSV 文本（含表头）", "纸质汇表", "CSV 粘贴标签", "single", 200),
    ("paper.csv_placeholder", "日期,星期,时段,序号,开会时间,预期结束时间,会议标题,主要内容,开会地点,参与人员,主办单位,主办人,主办,备注", "纸质汇表", "CSV 输入提示", "single", 500),
    ("paper.csv_hint", "格式参照「导出 CSV」：同一周内的日期，缺列可留空；导入会覆盖该周全部会议并生成一条修改记录。", "纸质汇表", "CSV 导入说明", "single", 500),
    ("transfer.title", "二维码跨网同步（QR 传输）", "二维码传输", "QR 弹窗标题", "single", 200),
    ("transfer.library_load_failed", "{src} 加载失败", "二维码传输", "依赖加载错误", "single", 200),
    ("transfer.library_unavailable", "无法加载 {src}", "二维码传输", "依赖不可用错误", "single", 200),
    ("transfer.week_label", "要发送的周（按周选择）", "二维码传输", "发送周标签", "single", 150),
    ("transfer.week_option", "周 {week}（{start_month}/{start_day} ~ {end_month}/{end_day}）", "二维码传输", "周选项模板", "single", 250),
    ("transfer.fps_label", "帧率（每秒切换）", "二维码传输", "帧率标签", "single", 100),
    ("transfer.fps_1", "1 帧/秒（更稳）", "二维码传输", "1 帧/秒选项", "single", 100),
    ("transfer.fps_2", "2 帧/秒", "二维码传输", "2 帧/秒选项", "single", 100),
    ("transfer.fps_3", "3 帧/秒（推荐）", "二维码传输", "3 帧/秒选项", "single", 100),
    ("transfer.fps_5", "5 帧/秒", "二维码传输", "5 帧/秒选项", "single", 100),
    ("transfer.fps_8", "8 帧/秒", "二维码传输", "8 帧/秒选项", "single", 100),
    ("transfer.fps_10", "10 帧/秒（更快）", "二维码传输", "10 帧/秒选项", "single", 100),
    ("transfer.send_placeholder", "点击「开始发送」生成二维码帧", "二维码传输", "发送占位提示", "single", 200),
    ("transfer.send_initial_status", "—", "二维码传输", "发送初始状态", "single", 50),
    ("transfer.send_hint", "接收方打开「接收」页扫码即可；跨网系（双方网络不通）时此方式可完成数据传播。帧率越高对方收齐越快，但单帧可读时间越短。", "二维码传输", "发送说明", "single", 500),
    ("transfer.recv_initial_status", "未开始接收", "二维码传输", "接收初始状态", "single", 100),
    ("transfer.camera_hint", "（摄像头需 HTTPS 或本机访问；也可用下方粘贴方式）", "二维码传输", "摄像头说明", "single", 300),
    ("transfer.paste_label", "手动粘贴（发送方点「复制文本」，或逐行粘贴二维码帧文本）", "二维码传输", "粘贴标签", "single", 300),
    ("transfer.paste_placeholder", "可粘贴：完整 JSON（从发送方\"复制文本\"得到）\n或每行一条二维码帧（WQR1|...）", "二维码传输", "粘贴输入提示", "single", 300),
    ("transfer.copy_success", "已复制整周数据（{size} KB）", "二维码传输", "复制成功提示", "single", 200),
    ("transfer.week_required", "请先选择周", "二维码传输", "周选择错误", "single", 100),
    ("transfer.encode_too_large", "数据过大，无法编码为二维码", "二维码传输", "编码错误", "single", 200),
    ("transfer.frame_alt", "二维码帧", "二维码传输", "二维码图片替代文字", "single", 100),
    ("transfer.send_status", "帧 {frame} / {total} · {fps} 帧/秒 · 数据 {count} 场会议 · 约 {seconds}s/轮", "二维码传输", "发送状态模板", "single", 300),
    ("transfer.camera_unsupported", "当前环境不支持摄像头（需 HTTPS 或本机访问）", "二维码传输", "摄像头不支持错误", "single", 200),
    ("transfer.scanning_status", "正在扫描…对准发送方屏幕上的二维码", "二维码传输", "扫描状态", "single", 200),
    ("transfer.camera_open_failed", "无法打开摄像头：{message}", "二维码传输", "摄像头打开错误", "single", 200),
    ("transfer.recv_status", "已接收 {got} / {total} 帧", "二维码传输", "接收状态模板", "single", 150),
    ("transfer.recv_complete_suffix", " · 全部收齐，点击「解析并同步到服务器」", "二维码传输", "接收完成状态", "single", 200),
    ("transfer.frame_incomplete", "帧不完整：已收 {got}/{total}", "二维码传输", "帧不完整错误", "single", 150),
    ("transfer.scan_check_failed", "扫码数据校验失败", "二维码传输", "扫码校验错误", "single", 150),
    ("transfer.invalid_json", "粘贴的 JSON 无效", "二维码传输", "JSON 无效错误", "single", 100),
    ("transfer.crc_failed", "校验失败（数据损坏）", "二维码传输", "数据损坏错误", "single", 150),
    ("transfer.frame_incomplete_short", "帧不完整", "二维码传输", "帧不完整简短错误", "single", 100),
    ("transfer.data_required", "请先扫码或粘贴数据", "二维码传输", "数据必填错误", "single", 150),
    ("transfer.invalid_data", "数据格式不正确", "二维码传输", "数据格式错误", "single", 100),
    ("transfer.sync_flex_suffix", " · 不定期 {flex} 场", "二维码传输", "不定期会议后缀", "single", 100),
    ("transfer.sync_success", "同步成功：周 {week} · {count} 场会议{flex_suffix} · 已设为当前周", "二维码传输", "同步成功提示", "single", 300),
    # 纸质汇表 PDF 专用文案（时段/星期/备注前缀与主页共用同一 key，改一处两边生效）
    ("pdf.col_time_label", "时间", "纸质汇表", "PDF 表头时间列", "single", 100),
    ("pdf.flex_section_title", "不定期会议", "纸质汇表", "PDF 不定期会议栏标题", "single", 100),
    ("pdf.prepared_suffix", "制表", "纸质汇表", "PDF 制表日期后缀", "single", 50),
)


UI_COPY_CATALOG: tuple[dict[str, Any], ...] = tuple(
    {
        "key": key,
        "default": default,
        "group": group,
        "label": label,
        "line_type": line_type,
        "multiline": line_type == "multi",
        "max_length": max_length,
    }
    for key, default, group, label, line_type, max_length in _CATALOG_ROWS
)

DEFAULT_VALUES: dict[str, str] = {item["key"]: item["default"] for item in UI_COPY_CATALOG}
# 便于调用方/测试使用的别名；实际接口始终以 UI_COPY_CATALOG 为白名单来源。
UI_COPY_DEFAULTS = DEFAULT_VALUES

_GROUP_KEYS = tuple(dict.fromkeys(item["group"] for item in UI_COPY_CATALOG))
_KEY_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_-]*\.[A-Za-z][A-Za-z0-9_-]*$")
_HTML_RE = re.compile(r"<!--|<\s*!|<\s*/?\s*[A-Za-z][^>]*>", re.IGNORECASE)


class UICopyValidationError(ValueError):
    """文案请求不符合固定白名单或纯文本约束。"""


def _metadata(key: str) -> dict[str, Any]:
    try:
        return next(item for item in UI_COPY_CATALOG if item["key"] == key)
    except StopIteration:
        raise UICopyValidationError(f"未知文案 key：{key}")


def validate_copy_value(key: str, value: Any) -> str:
    """校验并返回文案值；不做静默截断，所有非法输入由调用方转为 422。"""
    meta = _metadata(key)
    if not isinstance(value, str):
        raise UICopyValidationError(f"文案 {key} 必须是字符串")
    if len(value) > meta["max_length"]:
        raise UICopyValidationError(
            f"文案 {key} 超过长度限制（最多 {meta['max_length']} 个字符）"
        )
    if _HTML_RE.search(value):
        raise UICopyValidationError(f"文案 {key} 不允许包含 HTML 片段")
    for char in value:
        category = unicodedata.category(char)
        code = ord(char)
        # 界面文案统一单行纯文本；即使目录日后声明多行，也不接受控制字符。
        if category == "Cc" or category == "Cf":
            raise UICopyValidationError(f"文案 {key} 不允许包含控制字符")
        if 0xD800 <= code <= 0xDFFF:
            raise UICopyValidationError(f"文案 {key} 含有无效字符")
    return value


def validate_update(values: Mapping[str, Any] | None, reset_keys: list[Any] | None) -> tuple[dict[str, str], list[str]]:
    """校验 PUT 的 values/reset_keys，并拒绝相互冲突的 key。"""
    if values is None:
        values = {}
    if not isinstance(values, Mapping):
        raise UICopyValidationError("values 必须是对象")
    if reset_keys is None:
        reset_keys = []
    if not isinstance(reset_keys, list):
        raise UICopyValidationError("reset_keys 必须是数组")

    clean_values: dict[str, str] = {}
    for key, value in values.items():
        if not isinstance(key, str):
            raise UICopyValidationError("文案 key 必须是字符串")
        if not _KEY_RE.fullmatch(key):
            raise UICopyValidationError(f"未知文案 key：{key}")
        clean_values[key] = validate_copy_value(key, value)

    clean_reset: list[str] = []
    for key in reset_keys:
        if not isinstance(key, str) or not _KEY_RE.fullmatch(key):
            raise UICopyValidationError(f"未知文案 key：{key}")
        _metadata(key)
        if key not in clean_reset:
            clean_reset.append(key)
    overlap = sorted(set(clean_values).intersection(clean_reset))
    if overlap:
        raise UICopyValidationError(f"同一 key 不能同时修改并恢复默认：{', '.join(overlap)}")
    return clean_values, clean_reset


def load_overrides(conn) -> tuple[dict[str, str], dict[str, dict[str, str]]]:
    """读取 settings 中属于 ui_copy 命名空间且仍在白名单内的覆盖值。"""
    overrides: dict[str, str] = {}
    metadata: dict[str, dict[str, str]] = {}
    rows = conn.execute(
        "SELECT key, value, updated_at, updated_by FROM settings"
    ).fetchall()
    for row in rows:
        setting_key = row["key"]
        if not isinstance(setting_key, str) or not setting_key.startswith(SETTING_PREFIX):
            continue
        key = setting_key[len(SETTING_PREFIX):]
        if key not in DEFAULT_VALUES:
            # 忽略库中可能残留的未知 ui_copy key，防止绕过代码白名单。
            continue
        overrides[key] = row["value"]
        metadata[key] = {
            "updated_at": row["updated_at"],
            "updated_by": row["updated_by"],
        }
    return overrides, metadata


def merged_values(conn) -> tuple[dict[str, str], dict[str, str], dict[str, dict[str, str]]]:
    """返回 defaults、覆盖值、合并后的值，均只包含固定白名单 key。"""
    overrides, metadata = load_overrides(conn)
    values = dict(DEFAULT_VALUES)
    values.update(overrides)
    return values, overrides, metadata


def compute_revision(values: Mapping[str, str]) -> str:
    """对 schema + 合并后的内容做稳定 SHA-256 内容版本计算。"""
    canonical = json.dumps(
        {"schema_version": SCHEMA_VERSION, "values": dict(sorted(values.items()))},
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


# 兼容更直观的函数名。
revision = compute_revision


def public_payload(conn) -> dict[str, Any]:
    values, _overrides, _metadata = merged_values(conn)
    return {
        "schema_version": SCHEMA_VERSION,
        "revision": compute_revision(values),
        "values": values,
    }


def catalog_payload(conn) -> dict[str, Any]:
    values, overrides, updated = merged_values(conn)
    fields: list[dict[str, Any]] = []
    for item in UI_COPY_CATALOG:
        key = item["key"]
        field = {
            "key": key,
            "label": item["label"],
            "group": item["group"],
            "default": item["default"],
            "value": values[key],
            "overridden": key in overrides,
            "line_type": item["line_type"],
            "multiline": item["multiline"],
            "max_length": item["max_length"],
        }
        if key in updated:
            field.update(updated[key])
        fields.append(field)

    groups: list[dict[str, Any]] = []
    for group in _GROUP_KEYS:
        group_fields = [field for field in fields if field["group"] == group]
        groups.append({"key": group, "label": group, "fields": group_fields})
    return {
        "schema_version": SCHEMA_VERSION,
        "revision": compute_revision(values),
        "groups": groups,
        "fields": fields,
        "defaults": dict(DEFAULT_VALUES),
        "values": values,
        "overridden": sorted(overrides),
    }


def apply_update(conn, values: Mapping[str, Any] | None, reset_keys: list[Any] | None,
                 user: Mapping[str, Any]) -> dict[str, Any]:
    """在当前事务中应用覆盖/恢复默认，并返回新的公开 payload。"""
    clean_values, clean_reset = validate_update(values, reset_keys)
    name = str(user.get("display_name") or user.get("username") or "管理员")
    now = db.now_str()
    for key, value in clean_values.items():
        conn.execute(
            "INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?,?,?,?) "
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at, "
            "updated_by=excluded.updated_by",
            (SETTING_PREFIX + key, value, now, name),
        )
    for key in clean_reset:
        conn.execute("DELETE FROM settings WHERE key = ?", (SETTING_PREFIX + key,))

    payload = public_payload(conn)
    payload.update({
        "ok": True,
        "updated_keys": sorted(clean_values),
        "reset_keys": clean_reset,
    })
    return payload
