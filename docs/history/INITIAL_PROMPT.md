> **SUPERSEDED - historical only.** This is the original project prompt. Several rules below were later changed or removed (e.g. `reset_day`, default "Income" category, per-date "+" buttons). Do not implement from this file; see the root `CLAUDE.md` for current rules.

init this folder as git repository called "jajan"


stacks & specs:
- frontend and backend should lives inside the same root folder (this folder), this is a monorepo
- frontend: use newest react (typescript) version, with newest ant design version (https://ant.design/), name the frontend app "jajan", use standard styling, don't invent your own css, follow all defaults in ant design.. nothing more, i want this site to be looking exactly like what is demo-ed in the ant design website
- backend: django app, use newest version, name the django app "jajan", newest python 3.14, use uv, i dont want to hear standard python or even pyenv / conda
- make an efficient code, not too much complicated logic, so it is readable by me in the future.. i don't want to have a large learning curve reading code in this project (for both FE and BE app)
- use CLAUDE.md in the home dir for your memory, create skills for a possible "repetitive" tasks
- i want to always run using docker (docker compose) -> since this is personal project, the local docker container will serve both dev and prod.. also add separate postgres container serving the DB, i expect a total of 3 container (frontend, backend, postgres) -> name the frontend container "frontend", backend "backend", and postgres "postgres"
- use the latest postgres image version possible currently (but specify the version, not only "latest")
- create a makefile so that i can run the docker apps using "make dd" in one go

business rule:
- for context, this is a personal website where i want to track my income / expenses for every month
- make a menu bar in the left side of page, we only have one menu for now, we can add more menu later on
- i want to have a "kanban board" styled UI which can be configured per user -> the board contains this elements: selected MOB (month-of-book, MUST be configured at the start of board creation), list of transactions (per category), total per category, total that month.. each board serves as kind of "bucket" e.g. "Jajan bulanan"
- i can select which month to be showed in the current board (the board can only show one MOB) e.g. 2026 Jan, 2026 Feb, 2026 Mar, ... the default selected would be the current month (the month selection should be in the left menu bar)
- when creating a board, the default category will be "Income" (type income) and "Expenses" (type expenses)
- i can create category by clicking a "+" (add category) button in the most right side of the category cards array
- note that this is effective MOB, not a month (1-31), so MOB with day 25 reset date will include 25 Jan ~ 24 Feb (counted as MOB Feb.. Feb because it ended in Feb instead of Jan)
- each Category has a list of all possible dates (sorted ascending) for that MOB, inside each date lives the list of transactions in it, ordered by created timestamp.. and in the beginning of the category, the SUM of that category
- then in the board i want to see stats / insights for all of those transactions (e.g. total income, total expenses, remaining, remaining % in that MOB)
- for transactions, income should be recorded as positive decimals in DB, and expenses as negative decimals (yes decimals not integer)
- the category body should contains list of "+" (add) button for each date (i expect each card will contains around 28~31 "+" button, according to the month), to add transaction, create this button and then button will be changed into some kind of input card with this field: **Date (prefilled) by which "+" button clicked, Name, Amount, (optional) Note**
- then click "✓" (confirm) button to confirm add, or "X" (cancel) button to cancel and go back to rendering "+" (add) button, the last input should be retained in case i cancel and "+" on another date (case when i clicked the wrong date to input for)
- each element (transaction) can be copied -> it will trigger the same input card, pre-fill with the existing clicked transaction, and i can change everything on it
- each element can be moved to another date, effectively changing the transaction date, but only in that same category (later i might add support to change into a different category instead, but for now i want to have it moved in same category)
- this board should have a chaining effect just like a ledger, let user know if they need to provide some kind of starting balance (OPTIONAL, defaults to 0) in the board creation to support this feature
- no need auth since this is personal project.. i will add it later in case i want to serve this to other people (so the django user should contains only 1 user: me, but it will be scalable later) -> all django model should support multiple users, but for now this will be only me
- the website name called "Jajan", but it isn't specific to jajan (snacking), it just want to name it this for simplicity, i can always change this name later on
- make a dark mode toggle, this should be simple enough while using ant design 

this is an example of manually-build feature in excel that i have experienced for a single bucket, i have "Sisa bulan lalu" which is accumulated by previous MOB's residue, "Gaji" which is basically the budget, both counted
as "income" (income category), then the remaining transactions as expenses (expense category) -> so for this example, i will have 2 category (income and expenses) in a single bucket.. i can make it 3 (residue, budget,
expenses) if i want, and there is possibility i got another random income in the ongoing MOB (counted as income also), so this should be dynamic, please use this as reference

```
Income	2,103,928.5	
Expenses	-585,530.0	
Remains	1,518,398.5	
Remains %	72.17%	
		
MOB	2026-10	
Date	Item	Price
2026-09-26	Sisa bulan lalu	103,928.5
2026-09-26	Gaji	2,000,000.0
2026-09-26	Boost	-42,500.0
2026-09-27	Teh tarik	-16,000.0
2026-09-29	Jco	-46,000.0
2026-09-30	Dairy Queen	-25,000.0
2026-09-30	Nordpass 3/12	-61,097.0
2026-10-01	Zus	-40,000.0
2026-10-02	Captain	-70,000.0
2026-10-02	Dairy Queen	-25,000.0
2026-10-02	Kancha	-21,000.0
2026-10-04	Tianlala	-31,000.0
2026-10-06	Codashop (brawl)	-69,000.0
2026-10-07	Chatime	-37,000.0
2026-10-08	Luuca	-10,000.0
2026-10-08	Janji jiwa	-31,000.0
2026-10-09	Tomoro	-25,933.0
2026-10-09	Dairy Queen	-35,000.0
```

NOTE: ALL CONTENTS SHOULD BE IN ENGLISH, "jajan" is only my naming and don't represents anything

anything to be confirmed?