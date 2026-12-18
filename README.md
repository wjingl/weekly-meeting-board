# 软件中心 · 一周工作会议安排系统

局域网内自部署的**会议安排实时编辑与展示**系统：一个不变的网址公开显示本周会议安排，登录后即可编辑；所有修改按“周分支”以 Git 式修订记录留存，可回溯、可回滚；内置长期统计（时间分布、主办人/部门、多地点、参与方、GitHub 风格热力图、词云），支持任意时间范围。

纯 Python + 原生前端，零外部 CDN 依赖，全部组件本地运行，兼容 **x86_64 与 ARM64 Linux**（裸机 / systemd / Docker / 服务器子虚拟机均可一键部署）。

---

## 功能一览

| 功能 | 说明 |
|---|---|
| 公开查看 | 固定网址 `http://<主机>:8647/`，任何人可查看本周安排，无需登录 |
| 表格结构 | 周一～周日 × **上午 / 下午** 两个时段（以 **12:00** 分界自动分配，晚上并入下午）；顶部另有「今日安排」卡片（由整周表自动同步） |
| 结构化填写 | 每场会议区分：**时间、会议标题、地点、参与人员、主办单位、主办人**（+ 备注，内容统一写在备注中）；时间用下拉选择、以 12:00 自动分配上午/下午 |
| 主办拆分 | 主办**分「主办单位 + 主办人」两字段**填写保存（统计自动按人/按单位聚合），展示组合为 `参谋部王五主办` |
| 多地点 | 开会地点可填多个，用**顿号分隔**（如 `武汉值班室、三楼会议室`），统计时分别计数 |
| 登录编辑 | 仅登录用户可编辑；默认**仅本周可编辑**（管理员可编辑任意周），历史周只读回溯 |
| 备注自动继承 | 进入新的一周时**自动继承上一周备注**（并生成修订记录），便于快速小幅修改 |
| 矫正当前周 | 内网服务器时钟不可靠时，**管理员可手动矫正"当前周"**（指定任意日期，自动对齐到周一），可随时恢复按服务器时间自动计算；`/api/meta` 同时提供服务器实时时间 |
| 二维码跨网同步 | **管理员**可通过**二维码传输**（QR 动画帧 / 摄像头扫码 / 粘贴文本）把当周全部数据传播到另一套系统（跨隔离网系，无需网络互通），接收后**同步进服务器数据库**并自动把收方"当前周"矫正为收到的周；可选帧率，手机/电脑均支持 |
| 实时显示 | 前端每 30 秒自动同步他人修改，无需刷新 |
| 备注与制表人 | 每周表下方备注（任意文本）+ 制表人签名（由编辑者自行填写） |
| 修改记录 | 每次增删改自动留痕（作者/时间/消息），**按小时分组展示、点击展开细节**；可查看差异、一键回滚 |
| 历史回溯 | 上一周/下一周导航 + 日期选择器，可查看任意过往周 |
| 长期统计 | 总场次、周均、最忙时段、上下午分布、星期分布、每周趋势、**主办人/部门排行**、**多地点排行**、参与单位、部门出现次数、词云 |
| 统计时间范围 | 统计页可选 **近1月 / 近3月 / 近6月 / 近12月 / 全部 / 自定义起止日期**，所有图表联动刷新 |
| 统计页布局 | **热力图**（全年按日期顺序、按月划分、可切换年份）与**场次趋势曲线**（独占一行）默认显示；其余分区默认**折叠**，可点标题或**一键展开**；词云置底 |
| 深色 / 浅色模式 | 顶栏一键切换，自动记忆；浅色模式表格分隔线加深，同格多场会议按**固定色阶**（上午琥珀色系 / 下午靛紫色系）左色条区分 |
| 开放 API | `/api/*` REST 接口（只读公开、写入需令牌）；交互文档 `/api/docs` 默认**关闭**（设 `MEETING_ENABLE_DOCS=1` 打开）；登录支持 **MD5 摘要**（`password_md5`），便于命令行/脚本调用 |
| 命令行工具 | `scripts/meeting.sh`：登录（MD5）、读周、增删改会议、备注/制表人、修订、统计、导出 |
| 数据导出 | 每周 JSON / CSV（Excel 可直接打开，含 BOM） |
| 多端适配 | **电脑 / 平板 / 手机**自适应：手机端为**纯显示**（隐藏登录/编辑/传输等管理入口）；手机端一周按天折叠（显示 上午N场·下午N场），展开后上午/下午**两栏占满屏宽**、无需横滑 |
| 会议详情放大 | 点击任意会议卡片（电脑/手机/今日卡片）→ 打开**只读详情页**（与填写页面一致但不可编辑） |
| 今日安排 | 顶部「今日安排」按开会时间**从上到下连续排列**（电脑/手机一致），由整周表自动同步 |
| 页面刷新 | 顶栏内置**刷新**按钮（服务端已设缓存控制头，刷新即强制刷新） |
| 纯净模式 | 顶栏可切换**纯净模式**：**无任何图标、无色彩深浅、全部纯黑白**（白底黑字黑框、顶栏纯黑底白字、无阴影），仅影响展示 |
| 页面标题 | 标题与**放大头像**置于页面内容区顶部（不在蓝色顶栏内）；顶栏仅保留操作控件且按钮/框放大 |
| 细粒度查询 | 统计页新增**细粒度查询**：按 主办人/主办单位/地点/参与方/关键词(标题内容)/时段 + 时间范围 过滤，返回会议明细并可点开详情（如"某主办人某时间段办了多少次会"） |
| 常用快捷选项 | 编辑表单中**开会地点 / 主办单位 / 主办人 / 参与人员**支持快捷下拉：点击输入即弹出常用项（可筛选、可点选、仍可自由编辑）；可把当前输入"收藏"为常用项，并可**增删管理**（登录编辑者可用，全服务器共享） |
| 清空数据 | 上线前清空全部调试数据：`./scripts/meeting.sh reset`（或 `python -m app.seed --clear-data`），保留用户账号与矫正设置 |
| 纸质汇表 PDF | **一键导出 A4 横向单页纸质汇表**：左上角文字 / 正标题 / 周日期横幅+制表日期 / 三列表格（时间·上午·下午 × 周一~周日，格内含时间/地点/参加人员+右对齐(部门主办)）/ **底部全宽「不定期会议」合并栏** / 左下备注 / 右下文字；各输入框默认文字保存在 `data/paper_config.json`（非 .env），页面可改可存 |
| 不定期会议 | 每周表格下方**「不定期会议（未定日期）」栏**：可录入**无固定日期/时间**的会议（待定事项、临时安排），标题必填、其余同普通会议（地点/参与/主办/标记/备注）；按周保存、随周浏览与导出，**PDF 底部以左右贯穿的合并栏输出**；与普通会议一样计入修改记录、可回滚，支持 JSON 导出/导入与二维码跨网同步 |
| CSV 导入 | 按「导出 CSV」格式（Excel 填表）**导回系统**：登录后「导入 CSV」，解析校验后覆盖导入对应周并生成修改记录（同一周日期，逐行报错、整体回滚）。**注意：CSV 为「日期×时段」网格，不含不定期会议**（不定期会议请用 JSON 导出/导入） |
| 页面文案设置 | **管理员专属**：登录管理员后顶栏出现「文案设置」，可修改主页/统计页的标题、区块标题、字段标签、输入提示、说明与空态等**固定显示文案**，保存后本页立即生效、其他已打开页面 30 秒内自动同步。**其中 时段（上午/下午）、星期（周一~周日）、备注前缀等与纸质汇表 PDF 共用同一份配置，改动同步影响 PDF 生成**；PDF 专用文案（表头"时间"列、"不定期会议"栏标题、"制表"后缀）在目录"纸质汇表"分组中单独调整。改动存于数据库 `settings` 表（`ui_copy.` 前缀），随备份/升级保留，可逐条恢复默认。**功能按钮文字及其提示不在可编辑范围**，输入一律按纯文本处理（不允许 HTML/脚本） |

---

## 管理员账号（唯一）

系统内置管理员账号（**用户名默认 `admin`**），**首次启动且用户表为空时**自动创建：

| 场景 | 用户名 | 密码 |
|---|---|---|
| 开发环境（未指定） | `admin` | `admin` |
| 部署环境 | `admin`（或首次启动前在 `.env` 指定 `ADMIN_USERNAME`） | 由安装时的 `--admin-pass '你的密码'` 指定（写入 `.env` 的 `ADMIN_PASSWORD`） |

**账号名（用户名）规则：**
- 默认 `admin`；`install.sh` 不提供改用户名的参数，如需自定义，**首次启动前**在部署目录 `.env` 里加两行（安装脚本会保留已有行）：
  ```
  ADMIN_USERNAME='zhangsan'
  ADMIN_DISPLAY='张三'
  ```
  然后正常执行 `./scripts/install.sh --admin-pass '你的密码' --start`。仅用户表为空时生效（已有数据库时不会新建账号）。
- 用户名任意字符串（建议用英文字母/数字/下划线，长度 ≤ 64 字符；中文技术上可用，但命令行/脚本里不方便）；`ADMIN_DISPLAY` 是界面显示名（默认 `系统管理员`），与登录名无关。
- **安装之后不能直接“改用户名”**（无重命名命令）。要换账号：新建一个管理员账号（`--role admin`）替代使用，原 `admin` 保留在库里即可：
  ```bash
  cd /opt/meeting-board
  .venv/bin/python -m app.seed --username zhangsan --password '新密码' --role admin --display 张三
  ```
  之后用新账号登录。原账号无删除命令，建议把它的密码也设成强密码（或不用时不影响）。

**`--admin-pass '你的密码'` 的规则：**
- **可以任意指定**：非空字符串即可，中英文、数字、符号都行（命令里用单引号包住；含单引号时按 shell 规则转义）。**不要留空**，留空则使用默认 `admin/admin`。
- **长度建议 ≤ 128 字符**：网页登录接口对密码有 128 字符上限，超过后无法登录。
- 只在该次安装**首次启动、用户表为空**时用于创建管理员；把 `.env` 里的 `ADMIN_PASSWORD` 写进已有数据库不会生效（不会覆盖已有账号密码）。

**安装之后改密码**（网页没有改密界面，都在服务器上命令行操作，改完立即生效、无需重启）：

```bash
cd /opt/meeting-board
./scripts/meeting.sh passwd admin                 # 推荐：交互输入新密码（不回显，不落明文历史）
./scripts/meeting.sh passwd admin '新密码'         # 或直接指定（用户名按你的管理员账号名填）
# 底层等价命令：
.venv/bin/python -m app.seed --username admin --password '新密码' --update-password
```

> 改密后旧密码立即失效；如需让已登录的旧会话立刻失效，在网页点一次「退出登录」（服务端令牌版本 +1，该账号所有旧令牌作废）。忘记密码时同样用上面命令在服务器上直接重置（无需登录）。改密后可同步更新 `.env` 中的 `ADMIN_PASSWORD` 保持一致（可选；仅在重装/空库初始化时才会用到）。

> 说明：制表人、修订作者等均不是独立账号，而是**使用该管理员账号的人员自行填写**（制表人字段、备注等）。如需新增其他可编辑账号，可用 `app.seed` 创建编辑者账号（不影响唯一管理员）。
>
> 命令行/脚本调用时，可把 `ADMIN_PASSWORD` 的 **MD5**（`echo -n "密码" | md5sum`）随请求发送，避免在脚本中暴露明文，见下文「命令行工具」与 API 摘要。

### 页面文案设置（管理员）

用管理员登录主页或统计页后，顶栏出现固定的「文案设置」按钮，可修改系统**固定显示文案**（页面/区块标题、表头、字段标签、输入提示、说明与空态等）。要点：

- **可编辑范围**：仅收录在受控目录（`app/ui_copy.py` 的 `_CATALOG_ROWS`，与前端 `static/js/copy.js` 保持同构）内的显示文案；**功能按钮文字及其 `title`/`aria-label`、图标、路由、权限逻辑与数据交换协议不开放**。
- **纯文本安全**：输入按纯文本保存与渲染，含 HTML/控制字符、超长（目录内单字段限长）、未知 key 的请求会被服务端拒绝（422）；界面不做任何 HTML 注入。
- **存储与版本**：改动写入数据库 `settings` 表（`ui_copy.` 前缀），属于 `data/meeting.db`，随自动备份/升级原样保留，**升级/覆盖代码不会丢失**；接口返回 `revision`，其他已打开页面经 30 秒轮询自动刷新新文案。未改动的字段始终使用版本内置默认值（代码升级新增文案 key 后自动出现，无需迁移）。
- **权限**：`GET /api/ui-copy` 公开读取；`GET /api/ui-copy/catalog` 与 `PUT /api/ui-copy` 仅管理员（非管理员 403，未登录 401）。

---

## ⚠️ 首次安装用哪个脚本？（先看这里）

| 场景 | 用哪个脚本 | 说明 |
|---|---|---|
| **首次安装**（全新服务器） | `./scripts/install.sh --admin-pass '你的密码' --start` | **一次性**安装：解压内置 Python（离线包）→ 建 `.venv` → 离线装依赖 → 写 `.env` → 安装 systemd/Docker/守护进程 → 启动。装完就不用再跑它 |
| **日常启停运维**（安装之后） | `./service.sh start\|stop\|restart\|status\|info\|logs\|backup\|upgrade` | 自动识别部署方式（systemd / Docker / 守护进程）并转发 |
| **底层启动器**（内部调用 / 开发调试） | `./run.sh start\|stop\|status\|supervise-daemon` | 直接用 `.venv` 的 Python 运行 uvicorn，写 `data/meeting.pid` 与 `data/meeting.log`。由 `service.sh` 在守护进程模式下自动调用；**首次安装不需要先跑 `run.sh`** |
| **数据库备份** | `./service.sh backup` 或 `./backup.sh` | SQLite 在线热备到 `data/backups/` |

> 一句话记忆：**装 → `scripts/install.sh`；装完之后启停运维 → `service.sh`；`run.sh` 是 `service.sh` 在守护进程模式下的内部执行器（以及开发机调试入口），不是首次安装入口。**

---

## 快速开始（开发环境）

> **仅开发机调试用**（不需要安装 systemd 服务、一键部署请直接看下一节 `install.sh`）。生产/离线部署不要用 `run.sh` 作为首次安装。

```bash
# 1. 安装依赖（Python ≥ 3.10）
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt

# 2. 启动（默认端口 8647（部署默认））
./run.sh start          # 或: MEETING_PORT=8647 ./run.sh start

# 3. 打开
#    查看本周:   http://127.0.0.1:8647/
#    统计页:     http://127.0.0.1:8647/stats
#    API 文档:   http://127.0.0.1:8647/api/docs（默认关闭，MEETING_ENABLE_DOCS=1 开启）
```

### 日常运维（安装完成后）

一条命令即可启停，自动识别部署方式（systemd / Docker / 守护进程），无需记忆具体命令：

```bash
./service.sh start           # 启动服务
./service.sh stop            # 停止服务
./service.sh restart         # 重启服务
./service.sh status          # 查看运行状态
./service.sh info            # 运维信息（版本/端口/数据量/磁盘占用/自启状态）
./service.sh logs            # 实时查看日志（Ctrl+C 退出）
./service.sh backup          # 立即备份数据库（保留最近 14 份）
./service.sh autostart-on    # 配置开机自启（systemd 自动启用；supervise 用 crontab @reboot）
./service.sh autostart-off   # 取消开机自启
```

> `scripts/install.sh --start` 已包含启动；此脚本用于安装后的日常运维。

**重启后自启行为**：systemd 模式安装时已 `enable`（开机自动）；Docker 模式容器 `restart=unless-stopped`（随 Docker 启动自动拉起）；守护进程（supervise）模式默认**不**自启，请执行一次 `./service.sh autostart-on`（写入 crontab @reboot）。

**日志**：`data/meeting.log` 超 20MB 自动滚动保留 3 份（`run.sh` 内置，防磁盘写满）；systemd 模式日志在 journald（`./service.sh logs`）。

**备份与恢复**：

```bash
./service.sh backup                  # 手动备份 → data/backups/meeting-<时间戳>.db（600 权限）
# 建议 crontab 每天 3 点自动备份：
crontab -e   # 加入: 0 3 * * * cd /opt/meeting-board && ./backup.sh
# 恢复：./service.sh stop 后，用备份覆盖 data/meeting.db 再 ./service.sh start
#   cp data/backups/meeting-20260815-030000.db data/meeting.db
```

**升级**（推荐一键增量升级，自动备份、保数据）：

```bash
./service.sh upgrade /root/meeting-board-upgrade-<日期>.tar.gz   # 精简升级包（依赖未变化）
# 依赖有变化时用全量包：./service.sh upgrade /root/meeting-board-offline-<日期>.tar.gz
```

手工方式：用新版本替换 `app/ static/ scripts/ run.sh service.sh requirements*.txt README.md` 后 `./service.sh restart`（数据库自动兼容迁移；依赖变更时用全量包升级或重新执行 `./scripts/install.sh`）。

### 添加 / 管理用户

```bash
.venv/bin/python -m app.seed --username 张三 --password 123456 --role editor --display 张三
.venv/bin/python -m app.seed --username 张三 --password 新密码 --update-password
# 或直接命令行改密（运维）：./scripts/meeting.sh passwd admin 新密码
```

### 演示数据（可选）

```bash
.venv/bin/python -m app.demo_data --weeks 12   # 生成最近 12 周示例会议
.venv/bin/python -m app.demo_data --clear      # 清空业务数据（保留用户）
```

## 命令行工具（脚本快速读写，MD5 认证）

`scripts/meeting.sh` 通过开放接口快速读取/编辑，登录时只发送密码的 **MD5 摘要**，不暴露明文：

```bash
export MEETING_URL=http://127.0.0.1:8000        # 服务地址

./scripts/meeting.sh login admin '你的密码'      # 登录（令牌缓存到 ~/.meeting_token）
./scripts/meeting.sh week                        # 读取本周
./scripts/meeting.sh week --date 2026-08-17      # 读取指定周
./scripts/meeting.sh add --day 1 --period am --time 8:00 \
    --loc "武汉值班室、三楼会议室" --parts "二部、三部" --org "参谋部王五主办"
./scripts/meeting.sh edit 12 --time 8:30 --loc 武汉值班室 --day 1 --period am --org 参谋部王五主办
./scripts/meeting.sh del 12                      # 删除会议
./scripts/meeting.sh note "本周备注"              # 更新备注
./scripts/meeting.sh prepared 张三                # 更新制表人
./scripts/meeting.sh revisions                    # 修订记录
./scripts/meeting.sh stats --start 2026-01-01 --end 2026-12-31
./scripts/meeting.sh export --date 2026-08-10     # 导出 CSV
./scripts/meeting.sh reset                        # 上线前清空全部会议数据（保留用户账号）
```

> 提示：`edit` 为**部分更新**——只需给出要修改的字段（如 `edit 12 --remark 备注`），未给出的字段保持原值。

> 直接用接口时，登录请求体为 `{"username": "admin", "password_md5": "<md5(密码)>"}`；
> 明文 `password` 字段仍支持（网页端使用）。MD5 仅作局域网脚本便捷认证，请勿用于互联网暴露场景。

---

# 离线部署（内网空白服务器 · 推荐生产方式）

## 最省事：单文件安装器（推荐最终用户）

把 `dist/meeting-board-installer-<日期>-x86_64.run` 拷到服务器，**root 执行一条命令**即可——不用解压、不用装 Python、不用配环境：

```bash
sudo bash meeting-board-installer-20261218-x86_64.run
```

安装器会自动完成：

1. 校验架构（x86_64）与系统；
2. **在终端明文提示输入管理员 `admin` 的初始密码**（密码不打包在安装器里；输入后按回车，留空则取消安装）；
3. 把内置 Python 运行时、依赖 wheels、业务代码释放到 `/opt/meeting-board`；
4. 离线创建虚拟环境并安装依赖（**全程不联网**，不需要系统自带 python3/pip）；
5. 安装并启动 systemd 服务（开机自启）；
6. 放行防火墙端口（启用 firewalld 时）；
7. 打印访问地址与管理员账号。

> 安全保护：若 `/opt/meeting-board/data/meeting.db` 已存在（装过），安装器会**拒绝覆盖**并提示改用 `./service.sh upgrade`。

---

## 手动方式：离线全量包（需要自己解压）

内网服务器往往**无法联网下载任何组件**、且是**完全空白环境**（连 Python 都没有）。
离线部署包把 **Python 运行时（x86_64 + aarch64 双架构）+ 全部依赖 wheels + 前端组件 + 业务代码**
全部打包在一起，安装全程**零网络访问**：

```bash
# ① 在能联网的开发机/构建机上制作离线包（含内置 CPython 3.12 双架构 + 全部依赖）
./scripts/make_offline_package.sh
# 产物: dist/meeting-board-offline-<日期>.tar.gz（约 88MB，同时另出一个精简升级包）

# ② 拷贝到空白服务器（U盘 / 内网共享 / scp 均可）
# ③ 【首次安装】解压并一键安装（自动识别离线模式，全程断网）
tar -xzf meeting-board-offline-20260904.tar.gz
cd offline-stage
sudo ./scripts/install.sh --admin-pass '你的密码' --start
# 装完后验证：
curl -s http://127.0.0.1:8647/health     # 期望 {"ok":true,"version":"1.2.0",...}
```

> **注意**：首次安装只运行 `scripts/install.sh`；它装完会自动启动（`--start`）。**不要**先用 `./run.sh start` 去装，也不要先执行 `./service.sh`——`service.sh` 是安装完成后的日常运维入口，`run.sh` 是底层启动器（守护进程模式下由 `service.sh` 内部调用）。
> 包内 `run.sh / service.sh / scripts/install.sh / backup.sh` 均自带可执行权限（无需 chmod）。systemd 安装分支内部使用 `sudo`，请用 root 或带 sudo 的账号执行；无 sudo 的精简系统可改用 `--mode supervise`（不需要任何特权）。

说明：
- `install.sh` 检测到 `runtime/` 与 `wheels/` 即自动进入**离线模式**：解压内置 Python → 用内置 pip 从本地 wheels 装依赖 → 建 venv → 写 `.env` → 安装服务并启动，绝不访问网络（已用断网环境实测通过）。
- 离线包内置 **x86_64 与 aarch64 两套** CPython 3.12 运行时，无论服务器是 Intel 还是 ARM 都自动匹配。
- 离线模式下不支持在线构建 Docker 镜像（构建需联网拉取基础镜像），会自动降级为守护进程模式。
- 需要系统 glibc ≥ 2.17（主流发行版均满足；极老的 RHEL/CentOS 6 及 musl/Alpine 除外）。

---

# 部署文档（一键部署，自动适配平台与环境）

`scripts/install.sh` 会自动检测环境并选择部署方式：

| 检测到 | 自动选择 | 适用 |
|---|---|---|
| systemd 为 PID 1 | **systemd** 服务（开机自启） | 常规 Linux 服务器 / 虚拟机 |
| 有可用 Docker | **Docker** 容器（`--restart unless-stopped`） | 已装 Docker 的服务器 |
| 均无 | **守护进程**（supervise，崩溃自动重启） | 服务器子虚拟机 / LXC 容器等无 systemd 环境 |

平台（x86_64 / ARM64）由 Python 与镜像自动适配，无需手动区分。

## 方式 A：开发机打包 → 服务器一键部署（推荐）

```bash
# ① 开发机打包（产物 dist/meeting-board-<版本>.tar.gz，约 150K，不含 venv/数据）
./scripts/package.sh

# ② 拷贝到服务器（scp 或 U 盘）
scp dist/meeting-board-*.tar.gz user@服务器:/tmp/

# ③ 服务器上一键部署（自动选择 systemd / docker / 守护进程）
ssh user@服务器
mkdir -p /opt/meeting-board && tar -xzf /tmp/meeting-board-*.tar.gz -C /opt/meeting-board
cd /opt/meeting-board
./scripts/install.sh --admin-pass '你的密码' --start
```

参数说明：

```bash
./scripts/install.sh \
  --admin-pass 你的密码 \   # 管理员密码（必改）
  --mode auto|systemd|docker|supervise \  # 默认 auto 自动检测
  --port 8647 \             # 服务端口
  --start                   # 安装完成后立即启动
```

## 方式 B：手动部署（systemd）

```bash
sudo mkdir -p /opt/meeting-board && sudo cp -r app static requirements.txt run.sh /opt/meeting-board/
cd /opt/meeting-board && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
# 先写入管理员密码与端口（install.sh 也会自动生成；服务单元经 EnvironmentFile 读取）
echo "ADMIN_PASSWORD='你的密码'" > /opt/meeting-board/.env
echo "MEETING_PORT=8647" >> /opt/meeting-board/.env && chmod 600 /opt/meeting-board/.env
sudo cp deploy/meeting.service /etc/systemd/system/meeting.service
# 若部署目录不是 /opt/meeting-board，请同步修改单元中的 WorkingDirectory / ExecStart
sudo systemctl daemon-reload && sudo systemctl enable --now meeting
```

常用命令：`systemctl status meeting` / `restart` / `stop`；日志：`journalctl -u meeting -f`。

## 方式 C：Docker（多架构）

```bash
# 单机直接构建运行
docker build -t meeting-board:latest .
docker run -d --name meeting-board --restart unless-stopped \
  -p 8647:8647 -e ADMIN_PASSWORD='你的密码' -v /opt/meeting-board/data:/data meeting-board:latest

# 或构建多架构镜像推送仓库
docker buildx build --platform linux/amd64,linux/arm64 -t 你的仓库/meeting-board:latest --push .
```

## 方式 D：服务器子虚拟机 / 无 systemd 容器（守护进程）

```bash
cd /opt/meeting-board
MEETING_DATA_DIR=/opt/meeting-board/data ./scripts/install.sh --admin-pass '你的密码' --mode supervise --start
# 装完之后日常运维统一用 service.sh（会自动识别守护进程模式）：
./service.sh status | ./service.sh stop | ./service.sh start
```

守护进程崩溃后 3 秒自动重启（已在测试中验证：杀掉进程后自动恢复）。

> `run.sh` 只在开发调试或需要查看底层行为时直接用：`./run.sh status`、`./run.sh supervise`（前台守护）。正常生产运维请用 `./service.sh`。

## 配置（环境变量 / .env）

服务启动时会自动加载项目根目录的 `.env`（`install.sh` 自动生成；`run.sh` 读取 `.env`，systemd 单元通过 `EnvironmentFile` 注入），优先级高于默认值：

| 变量 | 默认 | 说明 |
|---|---|---|
| `MEETING_HOST` | `0.0.0.0` | 监听地址 |
| `MEETING_PORT` | `8647`（部署默认，不常用；开发可保持 8000） | 监听端口 |
| `MEETING_DATA_DIR` | `./data` | 数据目录（数据库/密钥/日志/备份） |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | `admin` / `admin` | 首次启动自动创建的唯一管理员 |
| `ADMIN_DISPLAY` | `系统管理员` | 管理员显示名 |
| `ALLOW_EDIT_PAST` | `0` | 设为 `1` 允许普通编辑者编辑历史周 |
| `LOGIN_TOKEN_TTL_DAYS` | `7` | 登录令牌有效期（天） |
| `MEETING_CORS_ORIGINS` | `*` | 跨域来源白名单（逗号分隔；内网收紧可设具体域名） |
| `MEETING_LOGIN_MAX_FAILS` | `5` | 登录连续失败 N 次后锁定 |
| `MEETING_LOGIN_LOCK_SECONDS` | `60` | 登录锁定时长（秒） |
| `MEETING_ENABLE_DOCS` | `0` | 设为 `1` 打开 `/api/docs` 交互文档（默认关闭减少攻击面） |

### 安全说明

- **默认口令**：首次启动默认 `admin / admin`，务必用 `./scripts/install.sh --admin-pass 你的密码` 指定；systemd 部署会自动注入 `.env`（`EnvironmentFile`），`--admin-pass` 真正生效。
- **令牌**：登录令牌 HMAC 签名、7 天有效、绑定用户令牌版本号——「退出登录」会调用服务端作废接口，已泄露的旧令牌立即失效（无需等过期）。
- **输入校验**：登录/正文/QR 导入均有长度与条目上限（单周最多 500 场），非法 `week_id`（非周一/格式错）返回 400 而非 500；CSV 导出自动转义 `=+-@` 开头的单元格，防 Excel 公式注入。
- **数据更新语义**：`PUT /entries/{id}` 为**部分更新**——只修改显式提供的字段（网页端提交完整表单；CLI/脚本可只改个别字段，不会误清空标题/备注等）。
- **响应头**：全局启用 `Content-Security-Policy`、`X-Frame-Options`、`X-Content-Type-Options`、`Referrer-Policy`。
- **备份权限**：`backup.sh` 生成的备份文件默认 600 权限（含口令哈希与令牌签名密钥）。

## 备份与升级

```bash
./service.sh backup   # 推荐：等价 backup.sh，保留最近 14 份
./backup.sh           # 或直接调用底层备份脚本
# 建议 crontab: 0 3 * * * /opt/meeting-board/backup.sh
```

**升级**（推荐一键增量升级，自动备份、停服、换代码、启动自检）：

```bash
./service.sh upgrade /root/meeting-board-upgrade-<日期>.tar.gz   # 精简升级包（依赖未变化，日常用）
./service.sh upgrade /root/meeting-board-offline-<日期>.tar.gz   # 全量包（依赖有变化时必须用）
```

手工方式：用新版替换 `app/`、`static/`、`requirements*.txt` 等后 `./service.sh restart`（数据库自动兼容；依赖变更时用全量包升级或重新执行 `./scripts/install.sh`）。

## 常见问题（FAQ）

- **端口被占用**：`--port 9000` 部署（`./scripts/install.sh --port 9000 --start`），或改 `.env` 中 `MEETING_PORT` 后 `./service.sh restart`。
- **局域网其他电脑打不开**：确认防火墙放行端口（如 `sudo ufw allow 8000`），并确认服务监听 `0.0.0.0`。
- **忘记管理员密码**：`cd 项目目录 && .venv/bin/python -m app.seed --username admin --password 新密码 --update-password`。
- **如何清空演示数据**：`.venv/bin/python -m app.demo_data --clear`。
- **Docker 模式数据在哪**：挂载卷 `/data`（默认映射 `项目目录/data`），备份该目录即可。
- **脚本如何免明文登录**：见「命令行工具」，发送 `password_md5`；如遇 401 请确认账号已用新密码登录过一次（会自动回填 MD5），或 `app.seed --update-password` 重新设置。

---

## 数据与修订模型

- 数据库：`data/meeting.db`（SQLite，WAL 模式，无需额外服务）。
- 以“周”为单位组织：每周对应一个分支 `week-2026-08-10`。
- 每次写入（新增/修改/删除会议、更新备注、更新制表人、回滚、新周备注继承）都记录一条修订，保存该周完整快照 → 可展示字段级 diff、可回滚到任意历史状态。
- 回滚操作本身也会生成一条新修订（“回滚至修订 #N”），保证操作留痕。

## 安全设计（封闭执行环境 · 防装到服务器后造成损害）

**执行环境封闭、依赖完全自包含：**
- 离线部署包内置 Python 运行时与全部依赖，安装与运行**全程零外网访问**（已断网实测）；
  系统本身没有任何联网下载、更新、回连外部地址的行为，装上即封闭运行。
- 数据仅存于自身目录下的 SQLite 单文件；不写系统目录、不改系统配置（systemd 单元为可选操作且路径明确）。

**认证与访问控制：**
- 密码 PBKDF2-SHA256 加盐哈希存储；登录令牌 HMAC 签名、7 天有效（可配置）。
- 登录接口带**限流**：同一来源连续失败 5 次锁定 60 秒（可配置），防暴力猜测。
- 查看/统计/导出公开（局域网全员）；**所有写操作必须登录**，且默认仅本周可编辑。
- 命令行/脚本使用 `password_md5` 认证，不在脚本中暴露明文。

**输入与注入防护：**
- 全部 SQL 参数化（无注入面）；所有用户填写内容在前端转义输出（防 XSS）。
- 无文件上传、无任意命令执行接口；接口仅提供结构化 CRUD 与查询。
- CORS 默认 `*` 便于内网工具调用，可用 `MEETING_CORS_ORIGINS` 收紧为固定来源。

**数据与文件权限：**
- 数据库文件与服务密钥权限收敛为仅服务用户可读写（0600）。
- 建议以**专用低权限用户**运行（systemd 单元已配置 `User=www-data`）。
- 提供一键热备 `backup.sh`；建议每日定时备份并异地留存。

**网络边界（建议）：**
- 默认仅监听内网地址；如需更严格，可配合防火墙只放行办公网段。
- 若部署环境超出内网（如暴露到互联网），应通过 TLS 网关（Nginx/Caddy/网关设备）加密并加访问控制；本系统定位为内网工具，不建议直接暴露公网。

## 目录结构

```
app/                  # 后端（FastAPI）
  main.py             # 应用入口/静态托管
  api.py              # 全部 REST 接口
  auth.py             # 登录/令牌/密码哈希
  db.py               # SQLite schema 与连接
  stats.py            # 统计计算（主办人解析/多地点拆分/时间范围）
  demo_data.py        # 演示数据生成
  seed.py             # 用户管理 CLI
static/               # 前端（原生 ES Module，无构建步骤）
  index.html          # 主页面（本周安排）
  stats.html          # 统计页（含时间范围选择）
  js/                 # app / edit / stats / heatmap / api / ui
  vendor/             # chart.js、wordcloud2.js（本地化开源组件）
deploy/meeting.service# systemd 单元示例
scripts/
  package.sh          # 一键打包源码部署包（dist/*.tar.gz）
  make_offline_package.sh  # 制作全离线部署包（内置 Python 双架构 + wheels，同时出精简升级包）
  make_single_installer.sh # 把离线包打成「单文件安装器」（一条命令安装，免解压）
  install.sh          # 【首次安装入口】一次性安装（自动检测 systemd/docker/守护进程 + 离线模式）
  meeting.sh          # 命令行工具（登录/读写/统计，MD5 认证）
  test_api.sh         # API 冒烟测试
requirements.lock     # 锁定版本依赖（离线安装依据）
service.sh            # 【日常运维入口】start/stop/restart/status/logs/backup/upgrade/autostart
run.sh                # 底层启动器（uvicorn 启动 + PID/日志；守护进程模式下由 service.sh 调用；开发调试用）
backup.sh             # 数据库备份（service.sh backup 也会调用）
Dockerfile            # 多架构镜像
```

## API 摘要

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/api/meta` | 公开 | 当前周 / 今天 |
| GET | `/api/weeks/current` | 公开 | 本周完整数据 |
| GET | `/api/weeks/by-date/{YYYY-MM-DD}` | 公开 | 任意日期所在周（新周自动继承上周备注） |
| GET | `/api/weeks` | 公开 | 全部周（分支）列表 |
| GET | `/api/weeks/{id}/revisions` | 公开 | 修订列表 |
| GET | `/api/weeks/{id}/revisions/{rid}` | 公开 | 修订差异 |
| GET | `/api/stats/overview` 等 | 公开 | 统计，均支持 `?start=YYYY-MM-DD&end=YYYY-MM-DD` 过滤时间范围（heatmap 另支持 `weeks=N`） |
| GET | `/api/export/weeks/{id}.json|.csv` | 公开 | 导出 |
| POST | `/api/auth/login` | 公开 | 登录获取令牌（支持 `password` 明文或 `password_md5` 摘要） |
| GET | `/api/auth/me` | 登录 | 当前用户 |
| POST | `/api/weeks/{id}/entries` | 登录·本周 | 新增会议（主办格式：`参谋部王五主办`；地点多值用顿号） |
| PUT | `/api/weeks/{id}/entries/{eid}` | 登录·本周 | 修改会议 |
| DELETE | `/api/weeks/{id}/entries/{eid}` | 登录·本周 | 删除会议 |
| GET | `/api/weeks/{id}/flex-entries` | 公开 | 不定期会议列表（无日期/时间） |
| POST | `/api/weeks/{id}/flex-entries` | 登录·本周 | 新增不定期会议（标题必填） |
| PUT | `/api/weeks/{id}/flex-entries/{fid}` | 登录·本周 | 修改不定期会议 |
| DELETE | `/api/weeks/{id}/flex-entries/{fid}` | 登录·本周 | 删除不定期会议 |
| PUT | `/api/weeks/{id}/note` `/prepared_by` | 登录·本周 | 备注 / 制表人 |
| POST | `/api/weeks/{id}/revisions/{rid}/revert` | 登录·本周 | 回滚 |
| PUT | `/api/settings/current_week` | 仅管理员 | 矫正当前周（`{"week_start":"任意日期"}`，自动对齐到周一） |
| DELETE | `/api/settings/current_week` | 仅管理员 | 取消矫正，恢复按服务器时间自动计算 |
| POST | `/api/weeks/import` | 仅管理员 | 二维码接收同步：导入整周数据（覆盖该周内容）并把当前周矫正为收到的周 |
| GET | `/api/ui-copy` | 公开 | 合并后的固定页面文案（含默认值+管理员覆盖值），返回 `schema_version` / `revision` / `values`，禁止缓存 |
| GET | `/api/ui-copy/catalog` | 仅管理员 | 文案目录：分组、字段元数据、默认值、当前值与是否已覆盖 |
| PUT | `/api/ui-copy` | 仅管理员 | 修改固定文案：`{"values": {...}, "reset_keys": [...]}`；白名单 key，纯文本（拒绝 HTML/超长/控制字符），记录操作者 |

写入请求头：`Authorization: Bearer <令牌>`。交互式文档：`/api/docs`。
