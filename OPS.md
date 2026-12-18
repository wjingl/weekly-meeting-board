# 运维命令手册（软件中心一周工作会议安排）

> 部署目录假设为 `/opt/meeting-board`；进入目录后执行 `./xxx`。
> 服务器为 root 时无需 sudo；普通用户需在命令前加 `sudo`（service.sh 会自动加）。

> **⚠️ 先分清四个脚本（避免用错）**
>
> | 场景 | 用哪个 | 说明 |
> |---|---|---|
> | **首次安装**（全新服务器，最省事） | `sudo bash meeting-board-installer-<日期>-x86_64.run` | 单文件安装器：免解压、免装 Python，自动装到 `/opt/meeting-board` 并启动；安装时终端明文提示输入管理员 `admin` 的初始密码（安装器内不存密码） |
> | **首次安装**（用离线包） | `./scripts/install.sh --admin-pass '你的密码' --start` | 一次性：解压内置 Python → 建 `.venv` → 装依赖 → 写 `.env` → 装服务 → 启动 |
> | **安装完成后的日常运维** | `./service.sh start\|stop\|restart\|status\|info\|logs\|backup\|upgrade` | 自动识别 systemd / Docker / 守护进程并转发 |
> | **底层启动器**（内部调用/开发调试） | `./run.sh ...` | 由 `service.sh` 在守护进程模式下调用；**不是首次安装入口** |
> | **数据库备份** | `./service.sh backup` 或 `./backup.sh` | 热备到 `data/backups/` |
>
> 如果服务已经装好，只需要重启：`./service.sh restart`（不要用 `run.sh`，也不要在 systemd/docker 模式下直接跑 `run.sh`）。
> 如果是从零部署（尚未安装），先做 `./scripts/install.sh --admin-pass '你的密码' --start`。

---

## 一、账户与密码管理

### 0. 首次安装时的 `--admin-pass`（密码怎么设）

```bash
./scripts/install.sh --admin-pass '任意非空字符串' --start
```

- **可以任意指定**：中英文、数字、符号都可以（建议用单引号包住，避免 shell 解释特殊字符）；**留空 = 默认 admin/admin**。
- 建议 **≤ 128 字符**（网页登录接口密码上限 128 字符，超长无法登录）。
- 它写入 `.env` 的 `ADMIN_PASSWORD`，**只在首次启动且用户表为空时**用于创建管理员 `admin`。已有数据（`data/meeting.db`）时修改 `.env` 的 `ADMIN_PASSWORD` **不会**改掉已有密码。
- **安装之后要改密码，看下面第 1 节，不要靠改 `.env`。**

### 1. 修改 / 重置管理员密码（安装之后）

网页界面**没有**改密码入口，在服务器部署目录执行命令行：

```bash
cd /opt/meeting-board

# 方式一（推荐）：交互输入新密码，不回显（不泄露明文、不留在命令历史）
./scripts/meeting.sh passwd admin

# 方式二：直接指定新密码（注意用单引号包裹）
./scripts/meeting.sh passwd admin '新密码'

# 方式三：底层命令（等价）
.venv/bin/python -m app.seed --username admin --password '新密码' --update-password

# 忘记密码时同样用上面命令重置（无需登录态）；改密后网页/CLI 用新密码登录
./scripts/meeting.sh login admin '新密码'
```

- 修改后**立即生效**，无需重启服务；旧密码与旧 MD5 立即失效
- 已登录的旧网页会话（令牌，默认 7 天有效）在到期前仍有效；如需立刻作废全部旧令牌，在网页点一次「退出登录」（服务端令牌版本 +1）
- 改密后可同步更新 `.env` 的 `ADMIN_PASSWORD` 保持一致（可选，仅空库重装时用到）
- 密码规则：任意非空字符串，建议 ≤ 128 字符（网页登录接口 `max_length=128`）

### 1b. 账号名（用户名）与显示名

- **默认用户名 `admin`**（`ADMIN_USERNAME`）；界面显示名默认 `系统管理员`（`ADMIN_DISPLAY`）。两者独立，登录用用户名。
- **首次安装时自定义用户名**：`install.sh` 没有 `--admin-user` 参数，需在**首次启动前**把下面两行写进部署目录的 `.env`（`install.sh` 的 `write_env` 会保留已有行，只补/改 `ADMIN_PASSWORD` 与 `MEETING_PORT`）：
  ```bash
  printf "ADMIN_USERNAME='zhangsan'\nADMIN_DISPLAY='张三'\n" > /opt/meeting-board/.env
  cd /opt/meeting-board && ./scripts/install.sh --admin-pass '你的密码' --start
  ```
  仅在用户表为空（全新库）时生效；已有 `data/meeting.db` 时改 `.env` 不会新增/改名账号。
- **用户名规则**：任意字符串，长度 ≤ 64 字符（登录接口 `max_length=64`），唯一；建议英文/数字/下划线，避免空格与特殊字符（命令行与 `.env` 里更省事）。中文可用但不推荐。
- **安装后换账号名**：没有重命名/删除命令，改为**新建一个管理员账号**替代：
  ```bash
  .venv/bin/python -m app.seed --username zhangsan --password '新密码' --role admin --display 张三
  ```
  创建完成后用新账号登录；原 `admin` 仍留在数据库中（不影响使用，建议其密码保持强密码）。
- **只改显示名**：`app.seed --username admin --password '当前密码' --role admin --display '新显示名'`（或重装前改 `.env` 的 `ADMIN_DISPLAY`，仅空库首次启动生效）。

### 2. 创建新用户（编辑者）

```bash
# 创建普通编辑者
.venv/bin/python -m app.seed --username 张三 --password 123456 --role editor --display 张三

# 创建管理员（通常只有一个 admin）
.venv/bin/python -m app.seed --username 李四 --password 123456 --role admin --display 李四

# 修改已有用户的密码 / 角色 / 显示名（--role 不传则保留原角色）
.venv/bin/python -m app.seed --username 张三 --password 新密码 --role editor --display 张三
```

### 3. CLI 登录令牌（meeting.sh）

```bash
./scripts/meeting.sh login admin 你的密码      # 登录，令牌缓存到 ~/.meeting_token（7 天有效）
./scripts/meeting.sh login admin              # 交互输入密码（不回显）
rm -f ~/.meeting_token                        # 手动登出 / 清除令牌
export MEETING_URL=http://127.0.0.1:8647      # 指定服务地址（默认 http://127.0.0.1:8000/api）
```

---

## 二、服务启停与日常运维

### 安装之后：service.sh（推荐，自动识别 systemd / Docker / 守护进程）

```bash
./service.sh start            # 启动服务
./service.sh stop             # 停止服务
./service.sh restart          # 重启服务（自动重载配置）
./service.sh status           # 查看运行状态
./service.sh info             # 运维总览：版本/端口/数据量/磁盘占用/开机自启/备份数
./service.sh logs             # 实时查看日志（Ctrl+C 退出）
./service.sh backup           # 立即备份数据库（保留最近 14 份）
./service.sh upgrade <包>     # 一键升级（备份→停服→换代码→启动→健康检查）
./service.sh autostart-on     # 配置开机自启（supervise 模式用 crontab；systemd 自动）
./service.sh autostart-off    # 取消开机自启
```

### 首次安装（全新部署）：scripts/install.sh

> **装好一次之后就不用再运行它**；日常启停用上面的 `service.sh`。

```bash
cd /opt/meeting-board
sudo ./scripts/install.sh --admin-pass '你的密码' --start
# 离线包解压后所在目录为 offline-stage/，在其中执行同一命令即可
```

### run.sh（底层启动器，一般不要直接用）

> 仅在两种情况下直接用：**开发机调试**，或 **service.sh 检测为守护进程(supervise)模式** 时由它内部调用（`run.sh supervise-daemon`）。生产 systemd / Docker 部署不要直接跑 `run.sh`。

```bash
./run.sh start                # 后台启动（写 PID 与日志）
./run.sh stop                 # 停止
./run.sh restart              # 重启
./run.sh status               # 状态 + 健康检查
./run.sh supervise            # 前台守护运行（崩溃自动重启）
./run.sh supervise-daemon     # 后台守护运行（service.sh 在 supervise 模式下调用）
./run.sh seed ...             # 等价 python -m app.seed
```

### 查看健康与版本

```bash
curl http://127.0.0.1:8647/health
# → {"ok":true,"version":"1.2.0","server_time":"..."}
```

---

## 三、会议数据操作（meeting.sh 命令行工具）

```bash
# 登录（MD5 认证，不暴露明文）
./scripts/meeting.sh login admin 密码

# 读取
./scripts/meeting.sh week                        # 本周安排
./scripts/meeting.sh week --date 2026-08-17      # 指定周

# 新增会议
./scripts/meeting.sh add --day 1 --period am --time 8:00 --time-end 9:00 \
    --title 周例会 --content 部署本周工作 \
    --loc 武汉值班室 --parts "二部、三部" \
    --unit 参谋部 --person 王五 --remark 备注

# 编辑会议（部分更新：只写要改的字段，其余保持原值）
./scripts/meeting.sh edit 12 --remark 改一下备注
./scripts/meeting.sh edit 12 --time 9:30 --loc 三楼会议室

# 删除会议
./scripts/meeting.sh del 12

# 备注 / 制表人
./scripts/meeting.sh note "本周备注内容"
./scripts/meeting.sh prepared 张三

# 修改记录 / 统计 / 导出
./scripts/meeting.sh revisions --date 2026-08-17
./scripts/meeting.sh stats --start 2026-01-01 --end 2026-12-31
./scripts/meeting.sh export --date 2026-08-17

# 清空全部会议数据（上线前清理调试数据；保留用户账号与矫正设置）
./scripts/meeting.sh reset
```

---

## 四、备份与恢复

```bash
# 手动备份（SQLite 在线热备，文件权限 600）
./service.sh backup
# 或
./backup.sh

# 查看备份
ls -l /opt/meeting-board/data/backups/

# 自动备份（每天 3 点）—— 加入 crontab
crontab -e    # 加入:
0 3 * * * cd /opt/meeting-board && ./backup.sh

# 恢复：先停服，用备份覆盖，再启动
./service.sh stop
cp /opt/meeting-board/data/backups/meeting-20260815-030000.db /opt/meeting-board/data/meeting.db
./service.sh start
```

---

## 五、升级（业界标准：备份 → 停服 → 换代码 → 更新依赖 → 启动自检）

> **版本与升级纪律（重要）**
> - 当前 **VERSION 1.0.0（离线包 20260816）为增量更新基线版**，首个支持 `service.sh upgrade` 的版本。
> - 本次部署允许全新安装（含重装）；**此后的每一次改进/发版，一律用 `./service.sh upgrade <新包>` 增量更新，禁止卸载重装**（卸载重装会丢数据）。
> - 升级前 `./service.sh info` 确认当前版本，升级后再次 info 核对新版本号。
>
> **版本记录**
> - **VERSION 1.1.0（不定期会议）**：周表下方新增「不定期会议（未定日期）」栏（标题必填，无日期/时间），随周保存；纸质汇表 PDF 底部新增全宽「不定期会议」合并栏；支持 JSON 导出/导入与二维码跨网同步；同步修复「修改会议主办单位/人后 PDF 主办不更新」的隐藏问题。升级用 `./service.sh upgrade <2026 新包>`。
> - **VERSION 1.2.0（页面文案设置）**：新增管理员专属「文案设置」入口（主页/统计页顶栏），可在线修改系统固定显示文案（标题/字段标签/说明/空态等，功能按钮除外），存于数据库 `settings` 表 `ui_copy.` 前缀，随备份与升级保留，可逐条恢复默认；**时段/星期/备注前缀等文案同步影响纸质汇表 PDF 生成**（PDF 专用项在"纸质汇表"分组：表头"时间"列、"不定期会议"栏标题、"制表"后缀）；接口 `GET /api/ui-copy`（公开）、`GET/PUT /api/ui-copy[/catalog]`（仅管理员）。升级用 `./service.sh upgrade <2026 新包>`；文案属数据库内容，`data/meeting.db` 不丢失即不丢失。

**核心原则：数据与代码分离。** 数据全在 `data/`（数据库/日志/备份/配置），`.env` 是配置；
升级时**只替换代码、绝不删除 data/ 与 .env**，数据一条不丢。

**两种安装包（`make_offline_package.sh` 每次构建同时产出）**：
| 包 | 大小 | 用途 |
|---|---|---|
| `meeting-board-offline-<日期>.tar.gz`（全量） | 约 88MB | 全新安装；**依赖（requirements.lock）有变化时的升级** |
| `meeting-board-upgrade-<日期>.tar.gz`（精简） | 约 8MB | **日常升级**（只含业务代码，几秒传完）；依赖未变化时自动跳过依赖安装，离线服务器不碰网络 |

```bash
# 一键升级（推荐）：自动 备份→停服→替换代码→更新依赖→启动→健康自检
./service.sh upgrade /root/meeting-board-upgrade-20260824.tar.gz   # 日常（精简包）
# 或依赖有变化时：
./service.sh upgrade /root/meeting-board-offline-20260824.tar.gz   # 全量包
# 看到「升级成功 ✅」即完成；升级前自动备份在 data/backups/
```

> **注意**：若误用精简包升级而 `requirements.lock` 实际有变化，升级会**明确报错中止**（提示改用全量包），不会静默漏装依赖。

> **首次升级**：若当前部署版本较旧、`service.sh` 还没有 `upgrade` 命令，
> 先用新包内的脚本执行一次（它会自动替换部署目录的 service.sh）：
> ```bash
> tar -xzf /root/meeting-board-offline-20260816.tar.gz -C /tmp
> /tmp/offline-stage/service.sh upgrade /root/meeting-board-offline-20260816.tar.gz
> ```
> 之后日常升级直接 `./service.sh upgrade <新包>` 即可。

**等价手动步骤**（与 upgrade 命令一致，供理解/排障）：
```bash
./service.sh stop                          # 1. 停服
./backup.sh                                # 2. 备份
tar -xzf 新包 -C /tmp && cd /tmp/offline-stage
cp -r app static scripts run.sh service.sh backup.sh requirements*.txt README.md OPS.md /opt/meeting-board/
cd /opt/meeting-board                       # 3. 替换代码（data/ 与 .env 原样保留！）
.venv/bin/pip install --no-index --find-links /tmp/offline-stage/wheels -r requirements.lock  # 4. 离线更新依赖
./service.sh start && ./service.sh status  # 5. 启动并确认
```

**回滚**：升级后如异常，从 `data/backups/` 恢复数据库，必要时还原旧代码：
```bash
./service.sh stop
cp data/backups/meeting-<时间戳>.db data/meeting.db
./service.sh start
```

---

## 六、数据清理 / 演示数据（开发用）

```bash
# 清空全部会议数据（周/条目/修订/常用快捷选项），保留用户与矫正设置
./scripts/meeting.sh reset
.venv/bin/python -m app.seed --clear-data      # 等价，脚本用

# 演示数据（仅开发环境）
.venv/bin/python -m app.demo_data --weeks 12   # 生成最近 12 周示例
.venv/bin/python -m app.demo_data --clear      # 清空演示数据（保留用户）
```

---

## 七、环境变量速查

| 变量 | 默认 | 说明 |
|---|---|---|
| `MEETING_PORT` | `8647` | 监听端口 |
| `MEETING_HOST` | `0.0.0.0` | 监听地址 |
| `MEETING_DATA_DIR` | `./data` | 数据目录（数据库/日志/备份/密钥） |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | `admin` / `admin` | 首次启动创建的管理员 |
| `MEETING_URL` | `http://127.0.0.1:8000/api` | meeting.sh 访问的服务地址 |
| `MEETING_TOKEN_FILE` | `~/.meeting_token` | CLI 令牌缓存文件 |
| `MEETING_LOGIN_MAX_FAILS` | `5` | 登录失败 N 次锁定 |
| `MEETING_LOGIN_LOCK_SECONDS` | `60` | 锁定秒数 |
| `MEETING_ENABLE_DOCS` | `0` | 设为 1 打开 /api/docs |
