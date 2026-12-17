# JarvisGiveaway 🎁

A simple system for tracking giveaway items (calendars, umbrellas, t-shirts, mugs…):

1. **Branches** – add the branches that give items away.
2. **Branch Stock** – record how many of each item you send to each branch.
3. **Give to Customer** – each branch records which customer got what. The system
   won't allow giving more than the branch has left.

Built with **React (Vite)**, **Node.js (Express)** and **PostgreSQL**.
Tables are created automatically on first start, with starter items already added.

---

## Option A – Run with Docker (recommended for the server)

```bash
docker compose up -d --build
```

Open **http://localhost:5490** (or `http://<server-ip>:5490`).

- Change the database password in `docker-compose.yml` (it appears twice) before using it for real.
- Data is kept in the `jarvisgiveaway_data` Docker volume, so it survives restarts.
- To change the port, edit `"5490:5490"` → `"YOURPORT:5490"`.

## Option B – Run on Windows without Docker (for development)

Needs **Node.js 18+** and **PostgreSQL** installed.

1. Create the database (pgAdmin or psql):
   ```sql
   CREATE DATABASE jarvisgiveaway;
   ```
2. Start the API:
   ```bash
   cd server
   copy .env.example .env      # then put your Postgres password in .env
   npm install
   npm run dev
   ```
3. In a second terminal, start the website:
   ```bash
   cd client
   npm install
   npm run dev
   ```
4. Open **http://localhost:5173**

To run it as one app without Docker: `cd client && npm run build`, then `cd ../server && npm start`
and open http://localhost:5490.

---

## Sign in (HRIS accounts)

Workers sign in with their **HRIS username and password**. Admin accounts, Corporate
Management staff and inactive/resigned employees are left out. A sign-in lasts 12 hours;
5 wrong passwords lock that username for 5 minutes. "Added by" on every record is filled
in automatically with the signed-in worker's name.

The list of workers is in `server/data/workers.json` (kept out of git). To refresh it from a
newer HRIS export (for new workers or changed passwords):

```bash
python tools/extract_workers.py path/to/hris.sql server/data/workers.json
docker compose up -d --build          # the list is reloaded every time the app starts
```

Workers removed from the list can no longer sign in.

## Customers (from the Jarvis main system)

The Customer name box suggests customers while you type. The list comes from the
Jarvis main system database dump (`jarvissystem`):

- `tablechargeaccount` – registered charge accounts (name, address, blacklisted)
- `tablepos` – the customer name on every sale (voided sales are skipped)

It is stored in `server/data/customers.csv` (about 33,000 customers) and loaded
into the `customers` table automatically the first time the app starts.

**To refresh it from a newer SQL export** (needs Python 3):

```bash
python tools/extract_customers.py path/to/jarvissystem.sql server/data/customers.csv
cd server
node src/customers.js          # updates the customers table (safe to run again)
```

With Docker, rebuild after updating the CSV, then run the import inside the container:

```bash
docker compose up -d --build
docker compose exec app node src/customers.js
```

Names that are not in the list can still be typed in — they are saved as new names.

## Folder layout

```
JarvisGiveaway/
├─ server/            Node.js + Express API
│  └─ src/
│     ├─ index.js     API routes
│     └─ db.js        PostgreSQL connection + tables
├─ client/            React website
│  └─ src/
│     ├─ pages/       Home, Give to Customer, Branch Stock, Branches, Items
│     ├─ ui.jsx       Shared pieces (pop-ups, messages, badges)
│     └─ styles.css   Colors and layout
├─ Dockerfile
└─ docker-compose.yml
```

## Database tables

| Table         | What it stores                                   |
|---------------|--------------------------------------------------|
| `branches`    | Branch name, location, contact person, phone     |
| `items`       | Item name, picture (emoji), category, unit       |
| `allocations` | Items sent to a branch (branch, item, quantity)  |
| `giveaways`   | Items given to customers (customer, item, qty…)  |

"Left at branch" = total sent to the branch − total given to customers.
