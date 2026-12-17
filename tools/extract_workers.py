"""
Make server/data/workers.json (the people who can sign in to JarvisGiveaway)
from the HRIS database export (humanresourcesystem .sql made by SQLyog / mysqldump).

Usage:
    python tools/extract_workers.py path/to/hris.sql server/data/workers.json

Who is included:
    - HRIS accounts with role "User" (Admin accounts are left out)
    - account is active, employee is active and not resigned/terminated
    - not in the CORPORATE MANAGEMENT department and no "corporate" job position
    - has a password
Passwords stay hashed exactly as in the HRIS, so workers use their HRIS password.
"""
import json, re, sys

WANT = {'aspnetusers', 'tableusergroups', 'tableemployees', 'tabledepartments', 'tablejobpositions'}
ESC = {'n': '\n', 'r': '\r', 't': '\t', '0': '\0'}


def parse_values(s):
    rows, i, n = [], 0, len(s)
    while i < n:
        while i < n and s[i] in ' \n\r\t,':
            i += 1
        if i >= n or s[i] == ';':
            break
        i += 1  # (
        row = []
        while True:
            while s[i] in ' \n\r':
                i += 1
            if s[i] == "'":
                i += 1
                buf = []
                while True:
                    c = s[i]
                    if c == '\\':
                        buf.append(ESC.get(s[i + 1], s[i + 1])); i += 2
                    elif c == "'":
                        if s[i + 1] == "'":
                            buf.append("'"); i += 2
                        else:
                            i += 1; break
                    else:
                        buf.append(c); i += 1
                row.append(''.join(buf))
            else:
                m = re.compile(r"[^,)]*").match(s, i)
                v = m.group(0).strip(); i = m.end()
                row.append(None if v == 'NULL' else v)
            while s[i] in ' \n\r':
                i += 1
            if s[i] == ',':
                i += 1; continue
            i += 1  # )
            break
        rows.append(row)
    return rows


def load(path):
    data = {}
    with open(path, encoding='utf-8', errors='replace') as f:
        for line in f:
            m = re.match(r"insert\s+into `(\w+)`\((.*?)\) values\s*(.*)", line, re.S)
            if not m or m.group(1) not in WANT:
                continue
            cols = [c.strip('`') for c in m.group(2).split(',')]
            body = m.group(3)
            while not body.rstrip().endswith(';'):
                body += next(f)
            data.setdefault(m.group(1), []).extend(dict(zip(cols, r)) for r in parse_values(body))
    return data


def title(s):
    return ' '.join(w.capitalize() for w in str(s or '').split())


def main(src, out):
    d = load(src)
    dep = {x['Id']: x['name'] for x in d.get('tabledepartments', [])}
    pos = {x['Id']: x['name'] for x in d.get('tablejobpositions', [])}
    emp = {e['Id']: e for e in d.get('tableemployees', [])}
    workers, skipped = [], {}
    for u in d.get('aspnetusers', []):
        e = emp.get(u['EmployeeId']) or {}
        department, position = dep.get(e.get('DepartmentId'), ''), pos.get(e.get('JobPositionId'), '')
        reason = None
        if u['UserRole'] != 'User':
            reason = 'admin'
        elif 'CORPORATE' in department.upper() or 'CORPORATE' in position.upper():
            reason = 'corporate'
        elif u['IsActive'] != '1' or e.get('IsActive') != '1' or e.get('DateResigned') or e.get('DateTerminated'):
            reason = 'inactive'
        elif not u['PasswordHash']:
            reason = 'no password'
        if reason:
            skipped[reason] = skipped.get(reason, 0) + 1
            continue
        name = title(f"{e.get('FirstName', '')} {e.get('Surname', '')}") or u['UserName']
        workers.append({
            'username': u['UserName'],
            'full_name': name,
            'department': department,
            'position': position,
            'password_hash': u['PasswordHash'],
        })
    workers.sort(key=lambda w: w['username'].lower())
    with open(out, 'w', encoding='utf-8') as f:
        json.dump(workers, f, indent=1, ensure_ascii=False)
    print(f'Saved {len(workers)} workers to {out}. Left out: {skipped}')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
