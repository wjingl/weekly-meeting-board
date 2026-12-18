"""命令行工具：创建/修改用户 / 清空会议数据。用法：
    python -m app.seed --username 张三 --password 123456 --role editor --display 张三
    python -m app.seed --username admin --password 新密码 --update-password
    python -m app.seed --clear-data        # 上线前清空全部会议数据（保留用户账号与快捷选项）
"""
import argparse

from . import db
from .auth import hash_password, md5_hex
from .main import seed_admin_if_empty


def main():
    ap = argparse.ArgumentParser(description="软件中心会议系统 - 用户管理 / 数据清理")
    ap.add_argument("--username")
    ap.add_argument("--password")
    ap.add_argument("--role", choices=["admin", "editor"], default=None,
                    help="角色（默认 editor；--update-password 时默认保留原角色）")
    ap.add_argument("--display", default="")
    ap.add_argument("--update-password", action="store_true", help="仅更新已有用户的密码")
    ap.add_argument("--clear-data", action="store_true",
                    help="清空全部会议数据（周/条目/修订），保留用户账号与快捷选项（上线前清理调试数据）")
    args = ap.parse_args()

    db.init_db()
    seed_admin_if_empty()

    if args.clear_data:
        with db.get_conn() as conn:
            cw = conn.execute("SELECT COUNT(*) c FROM weeks").fetchone()["c"]
            ce = conn.execute("SELECT COUNT(*) c FROM entries").fetchone()["c"]
            cr = conn.execute("SELECT COUNT(*) c FROM revisions").fetchone()["c"]
            cq = conn.execute("SELECT COUNT(*) c FROM quick_options").fetchone()["c"]
            conn.execute("DELETE FROM entries")
            conn.execute("DELETE FROM revisions")
            conn.execute("DELETE FROM weeks")
            conn.execute("DELETE FROM quick_options")
        print(f"已清空会议数据：{cw} 个周 / {ce} 条会议 / {cr} 条修订 / {cq} 条常用快捷选项"
              f"（用户账号与矫正设置保留）")
        return

    if not args.username or not args.password:
        ap.error("创建/修改用户需要 --username 与 --password（或使用 --clear-data 清空数据）")

    with db.get_conn() as conn:
        exist = conn.execute("SELECT * FROM users WHERE username = ?", (args.username,)).fetchone()
        if exist:
            new_role = args.role if args.role else exist["role"]  # 保留原角色
            if args.update_password or args.role:
                conn.execute(
                    "UPDATE users SET password_hash=?, password_md5=?, role=?, display_name=? WHERE username=?",
                    (hash_password(args.password), md5_hex(args.password), new_role,
                     args.display or exist["display_name"], args.username))
                print(f"已更新用户：{args.username}（角色：{new_role}）")
            else:
                print(f"用户已存在：{args.username}，如需改密请加 --update-password")
        else:
            conn.execute(
                "INSERT INTO users (username, display_name, password_hash, password_md5, role, created_at) "
                "VALUES (?,?,?,?,?,?)",
                (args.username, args.display or args.username,
                 hash_password(args.password), md5_hex(args.password),
                 args.role or "editor", db.now_str()))
            print(f"已创建用户：{args.username}（角色：{args.role or 'editor'}）")


if __name__ == "__main__":
    main()
