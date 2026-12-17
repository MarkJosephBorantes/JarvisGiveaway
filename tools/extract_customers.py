"""
Make server/data/customers.csv from the Jarvis main system MySQL dump (jarvissystem).

    python tools/extract_customers.py jarvisgiveaway.sql server/data/customers.csv

Customers come from:
  - tablechargeaccount  (registered charge accounts: name, address, blacklist flag)
  - tablepos            (customer name typed on each sale; voided sales are skipped)
Names are de-duplicated ignoring capitals, spaces and punctuation.
Then load them with:  cd server && node src/customers.js
"""
import csv, re, sys

def parse_tuple(line):
    """Parse one MySQL values line like (1,'A',NULL,...), into a list."""
    vals, cur, i, n, inq, quoted = [], [], line.find('(') + 1, len(line), False, False
    while i < n:
        c = line[i]
        if inq:
            if c == '\\' and i + 1 < n:
                cur.append({'n': '\n', 'r': '\r', 't': '\t', '0': ''}.get(line[i + 1], line[i + 1])); i += 2; continue
            if c == "'":
                if i + 1 < n and line[i + 1] == "'": cur.append("'"); i += 2; continue
                inq = False; i += 1; continue
            cur.append(c); i += 1; continue
        if c == "'": inq = True; quoted = True; i += 1; continue
        if c in ',)':
            tok = ''.join(cur)
            vals.append(None if (not quoted and tok.strip() == 'NULL') else tok)
            cur, quoted = [], False
            if c == ')': return vals
            i += 1; continue
        cur.append(c); i += 1
    return None  # value spans several lines (rare) -> skipped

JUNK = {'', 'walkin', 'walkincustomer', 'cash', 'gcash', 'na', 'none', 'customer', 'x', 'xx', 'xxx',
        'test', 'nil', 'null', 'unknown', 'noname'}
key = lambda s: re.sub(r'[^a-z0-9ñ]+', '', (s or '').lower())
tidy = lambda s: re.sub(r'\s+', ' ', (s or '').strip())

def main(src, out):
    cust, table, cols = {}, None, None
    counts = {'tablechargeaccount': 0, 'tablepos': 0, 'void': 0, 'skipped': 0}
    with open(src, encoding='utf-8', errors='replace') as f:
        for line in f:
            if line.startswith('insert  into `') or line.startswith('INSERT INTO `'):
                table = line.split('`')[1]
                cols = [c.strip('` ') for c in line[line.find('(') + 1:line.find(') values')].split(',')] \
                    if table in ('tablechargeaccount', 'tablepos') else None
                continue
            if not cols or not line.startswith('('):
                if line.startswith(('/*Table', 'CREATE TABLE', 'DROP TABLE')): cols = None
                continue
            v = parse_tuple(line)
            if v is None or len(v) != len(cols): counts['skipped'] += 1; continue
            r = dict(zip(cols, v)); counts[table] += 1
            if table == 'tablechargeaccount':
                name = tidy(r['AccountName']); k = key(name)
                if len(k) < 2 or k in JUNK or k.isdigit(): continue
                c = cust.setdefault(k, dict(sales=0, last_sale=''))
                c.update(name=name, address=tidy(r['Address']), source='Charge account',
                         account_id=r['AccountId'], blacklisted=r.get('IsBlockList') == '1')
            else:
                if r.get('IsVoidInvoice') == '1': counts['void'] += 1; continue
                name = tidy(r['CustomerName']); k = key(name)
                if len(k) < 2 or k in JUNK or k.isdigit(): continue
                c = cust.get(k)
                if c is None:
                    c = cust[k] = dict(name=name, address=tidy(r['Address']), source='Sales', account_id='',
                                       blacklisted=False, sales=0, last_sale='')
                c['sales'] += 1
                d = r.get('DateSale') or ''
                if d > c['last_sale']:
                    c['last_sale'] = d
                    if c['source'] == 'Sales' and tidy(r['Address']): c['address'] = tidy(r['Address'])
    with open(out, 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        w.writerow(['name', 'address', 'source', 'account_id', 'blacklisted', 'sales', 'last_sale'])
        for c in sorted(cust.values(), key=lambda c: c['name'].upper()):
            w.writerow([c['name'], c['address'], c['source'], c['account_id'], int(c['blacklisted']), c['sales'], c['last_sale']])
    print(f"Charge accounts: {counts['tablechargeaccount']}, sales: {counts['tablepos']} "
          f"(voided skipped: {counts['void']}), unreadable lines: {counts['skipped']}")
    print(f"Unique customers written to {out}: {len(cust)}")

if __name__ == '__main__':
    if len(sys.argv) != 3: sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
