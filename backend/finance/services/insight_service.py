from datetime import date, timedelta
from decimal import Decimal
from typing import Tuple, Dict, Any, Optional

from ..models import Board, MOB, Transaction
from ..serializers import BoardSerializer


def calculate_insights(
    board_ids_param: Optional[str] = None,
    mob_single: Optional[str] = None,
    start_mob_param: Optional[str] = None,
    end_mob_param: Optional[str] = None,
) -> Tuple[Optional[Dict[str, Any]], Optional[Dict[str, Any]], int]:
    """
    Computes insights analytics across boards and MOB periods.
    Returns:
        (data_dict, error_dict, status_code)
    """
    if board_ids_param and board_ids_param.strip():
        try:
            board_ids = [int(b.strip()) for b in board_ids_param.split(',') if b.strip()]
            boards = list(Board.objects.filter(id__in=board_ids))
        except ValueError:
            return None, {'error': 'board_ids must be comma-separated integers'}, 400
    else:
        boards = list(Board.objects.all())

    if not boards:
        return {
            'boards': [],
            'mob_list': [],
            'target_mob': mob_single or end_mob_param or '',
            'is_ongoing_mob': False,
            'current_day_of_cycle': None,
            'summary': {
                'total_income': Decimal('0.00'),
                'total_expenses': Decimal('0.00'),
                'net_savings': Decimal('0.00'),
                'savings_rate': 0.0,
                'total_budget': Decimal('0.00'),
                'budget_utilization_pct': 0.0,
            },
            'mob_trends': [],
            'mob_bucket_series': [],
            'weekly_trends': [],
            'daily_cumulative': [],
            'bucket_breakdown': [],
            'category_breakdown': [],
            'top_expenses': [],
        }, None, 200

    # MOB range parsing
    start_mob = start_mob_param
    end_mob = end_mob_param

    if mob_single:
        start_mob = mob_single
        end_mob = mob_single
    elif not start_mob:
        today = date.today()
        curr_mob = today.strftime('%Y-%m')
        end_mob = end_mob or curr_mob
        y, m = map(int, end_mob.split('-'))
        m_start = m - 5
        y_start = y
        while m_start <= 0:
            m_start += 12
            y_start -= 1
        start_mob = f"{y_start:04d}-{m_start:02d}"

    if not end_mob:
        end_mob = start_mob

    y1, m1 = map(int, start_mob.split('-'))
    y2, m2 = map(int, end_mob.split('-'))
    if (y1, m1) > (y2, m2):
        y1, y2 = y2, y1
        m1, m2 = m2, m1

    mob_list = []
    cur_y, cur_m = y1, m1
    while (cur_y, cur_m) <= (y2, m2):
        mob_list.append(f"{cur_y:04d}-{cur_m:02d}")
        cur_m += 1
        if cur_m > 12:
            cur_m = 1
            cur_y += 1

    # Calculate periods and fetch/cache MOB objects
    board_mob_periods = {}
    all_min_date = None
    all_max_date = None

    existing_mobs = {
        (m.board_id, m.mob_str): m
        for m in MOB.objects.filter(board__in=boards, mob_str__in=mob_list)
    }

    for b in boards:
        board_mob_periods[b.id] = {}
        for m in mob_list:
            m_obj = existing_mobs.get((b.id, m))
            if m_obj:
                s_date, e_date = m_obj.start_date, m_obj.end_date
            else:
                s_date, e_date = b.get_period_for_mob(m)
            board_mob_periods[b.id][m] = (s_date, e_date)
            if all_min_date is None or s_date < all_min_date:
                all_min_date = s_date
            if all_max_date is None or e_date > all_max_date:
                all_max_date = e_date

    tx_qs = Transaction.objects.filter(
        mob__board__in=boards,
        mob__mob_str__in=mob_list
    ).select_related('category', 'mob', 'mob__board')

    transactions = list(tx_qs)

    # Income = rows of the income category; expenses = negative rows of spending categories;
    # budget = allocations (positive rows of rollover and budgeted categories), which are not income.
    mob_trends_map = {}
    bucket_totals = {
        b.id: {
            'board_id': b.id,
            'board_name': b.name,
            'income': Decimal('0.00'),
            'expenses': Decimal('0.00'),
            'budget': Decimal('0.00'),
            'funded_expenses': Decimal('0.00'),  # what the budget (allocations) is measured against
        } for b in boards
    }

    for m in mob_list:
        mob_trends_map[m] = {
            'mob': m,
            'income': Decimal('0.00'),
            'expenses': Decimal('0.00'),
            'net': Decimal('0.00'),
            'by_bucket': {
                b.id: {
                    'board_id': b.id,
                    'board_name': b.name,
                    'income': Decimal('0.00'),
                    'expenses': Decimal('0.00'),
                    'net': Decimal('0.00'),
                    'budget': Decimal('0.00'),
                } for b in boards
            },
        }

    category_totals = {}
    weekly_map = {}
    target_mob_for_pace = mob_list[-1]
    daily_pace_map = {}

    for tx in transactions:
        tx_board = tx.mob.board
        b_id = tx_board.id
        tx_date = tx.date
        amt = tx.amount
        kind = tx.kind

        matched_mob = tx.mob.mob_str
        if matched_mob not in mob_trends_map:
            continue
        mob_bucket = mob_trends_map[matched_mob]['by_bucket'][b_id]

        if kind == 'income':
            mob_trends_map[matched_mob]['income'] += amt
            mob_bucket['income'] += amt
            bucket_totals[b_id]['income'] += amt
        elif kind == 'expense':
            abs_exp = abs(amt)
            mob_trends_map[matched_mob]['expenses'] += abs_exp
            mob_bucket['expenses'] += abs_exp
            bucket_totals[b_id]['expenses'] += abs_exp
            if tx.category.is_funded:
                bucket_totals[b_id]['funded_expenses'] += abs_exp
        elif tx.category.is_funded:
            mob_bucket['budget'] += amt
            bucket_totals[b_id]['budget'] += amt

        cat_key = tx.category_id
        if cat_key not in category_totals:
            category_totals[cat_key] = {
                'category_id': tx.category_id,
                'category_name': tx.category.name,
                'board_id': b_id,
                'board_name': tx_board.name,
                'income': Decimal('0.00'),
                'expenses': Decimal('0.00'),
                'budget': Decimal('0.00'),
                'tx_count': 0,
            }
        if kind == 'income':
            category_totals[cat_key]['income'] += amt
        elif kind == 'expense':
            category_totals[cat_key]['expenses'] += abs(amt)
        elif tx.category.is_funded:
            category_totals[cat_key]['budget'] += amt
        category_totals[cat_key]['tx_count'] += 1

        if kind == 'allocation':
            continue

        week_start = tx_date - timedelta(days=tx_date.weekday())
        week_key = week_start.isoformat()
        if week_key not in weekly_map:
            weekly_map[week_key] = {
                'week_start': week_key,
                'week_label': f"Wk of {week_start.strftime('%b %d')}",
                'expenses': Decimal('0.00'),
                'income': Decimal('0.00'),
                'by_bucket': {b.name: Decimal('0.00') for b in boards},
            }
        if kind == 'expense':
            weekly_map[week_key]['expenses'] += abs(amt)
            weekly_map[week_key]['by_bucket'][tx_board.name] += abs(amt)
        else:
            weekly_map[week_key]['income'] += amt

        if matched_mob == target_mob_for_pace and kind == 'expense':
            day_offset = tx_date.day
            if day_offset not in daily_pace_map:
                daily_pace_map[day_offset] = {
                    'day': day_offset,
                    'date': tx_date.isoformat(),
                    'expenses': Decimal('0.00'),
                }
            daily_pace_map[day_offset]['expenses'] += abs(amt)

    mob_trends = []
    overall_income = Decimal('0.00')
    overall_expenses = Decimal('0.00')

    for m in mob_list:
        item = mob_trends_map[m]
        item['net'] = item['income'] - item['expenses']
        for b_id, b_info in item['by_bucket'].items():
            b_info['net'] = b_info['income'] - b_info['expenses']
        overall_income += item['income']
        overall_expenses += item['expenses']
        mob_trends.append(item)

    mob_bucket_series = []
    for m in mob_trends:
        for b_id, b_info in m['by_bucket'].items():
            mob_bucket_series.append({
                'mob': m['mob'],
                'board_id': b_id,
                'board_name': b_info['board_name'],
                'income': float(b_info['income']),
                'expenses': float(b_info['expenses']),
                'net': float(b_info['net']),
                'budget': float(b_info['budget']),
            })

    weekly_trends = []
    for w_k in sorted(weekly_map.keys()):
        w_item = weekly_map[w_k]
        weekly_trends.append({
            'week_start': w_item['week_start'],
            'week_label': w_item['week_label'],
            'expenses': float(w_item['expenses']),
            'income': float(w_item['income']),
            'by_bucket': {k: float(v) for k, v in w_item['by_bucket'].items()}
        })

    today = date.today()
    daily_cumulative = []
    cum_sum = Decimal('0.00')

    target_mob_start = None
    target_mob_end = None
    max_days = 31
    for b in boards:
        s_d, e_d = board_mob_periods[b.id][target_mob_for_pace]
        if target_mob_start is None or s_d < target_mob_start:
            target_mob_start = s_d
        if target_mob_end is None or e_d > target_mob_end:
            target_mob_end = e_d
        max_days = max(max_days, (e_d - s_d).days + 1)

    is_ongoing_mob = False
    current_day_of_cycle = None

    if target_mob_start and target_mob_end:
        if target_mob_start <= today <= target_mob_end:
            is_ongoing_mob = True
            current_day_of_cycle = (today - target_mob_start).days + 1
        elif today < target_mob_start:
            is_ongoing_mob = True
            current_day_of_cycle = 0

    limit_days = max_days
    if is_ongoing_mob and current_day_of_cycle is not None:
        limit_days = min(max_days, max(0, current_day_of_cycle))

    for d in range(1, limit_days + 1):
        day_exp = daily_pace_map.get(d, {}).get('expenses', Decimal('0.00'))
        cum_sum += day_exp
        daily_cumulative.append({
            'day_of_cycle': d,
            'daily_expenses': float(day_exp),
            'cumulative_expenses': float(cum_sum),
            'is_current_day': (d == current_day_of_cycle) if is_ongoing_mob else False,
        })

    overall_net = overall_income - overall_expenses
    savings_rate = float((overall_net / overall_income) * 100) if overall_income > 0 else 0.0
    total_monthly_budget = sum((b['budget'] for b in bucket_totals.values()), Decimal('0.00'))
    funded_expenses = sum((b['funded_expenses'] for b in bucket_totals.values()), Decimal('0.00'))
    budget_util_pct = float((funded_expenses / total_monthly_budget) * 100) if total_monthly_budget > 0 else 0.0

    top_txs = [tx for tx in transactions if tx.kind == 'expense']
    top_txs.sort(key=lambda x: x.amount)
    top_expenses_data = [
        {
            'id': tx.id,
            'name': tx.name,
            'amount': float(abs(tx.amount)),
            'date': tx.date.isoformat(),
            'category_name': tx.category.name,
            'board_name': tx.mob.board.name,
            'note': tx.note,
        } for tx in top_txs[:10]
    ]

    return {
        'boards': BoardSerializer(boards, many=True).data,
        'mob_list': mob_list,
        'target_mob': target_mob_for_pace,
        'is_ongoing_mob': is_ongoing_mob,
        'current_day_of_cycle': current_day_of_cycle,
        'summary': {
            'total_income': float(overall_income),
            'total_expenses': float(overall_expenses),
            'net_savings': float(overall_net),
            'savings_rate': round(savings_rate, 1),
            'total_budget': float(total_monthly_budget),
            'budget_utilization_pct': round(budget_util_pct, 1),
        },
        'mob_trends': [
            {
                'mob': m['mob'],
                'income': float(m['income']),
                'expenses': float(m['expenses']),
                'net': float(m['net']),
                'by_bucket': {b_id: {
                    'board_id': b_id,
                    'board_name': info['board_name'],
                    'income': float(info['income']),
                    'expenses': float(info['expenses']),
                    'net': float(info['net']),
                    'budget': float(info['budget']),
                } for b_id, info in m['by_bucket'].items()}
            } for m in mob_trends
        ],
        'mob_bucket_series': mob_bucket_series,
        'weekly_trends': weekly_trends,
        'daily_cumulative': daily_cumulative,
        'bucket_breakdown': [
            {
                'board_id': b_id,
                'board_name': b_info['board_name'],
                'income': float(b_info['income']),
                'expenses': float(b_info['expenses']),
                'budget': float(b_info['budget']),
                'budget_utilization_pct': round(float((b_info['funded_expenses'] / b_info['budget']) * 100), 1) if b_info['budget'] > 0 else None,
            } for b_id, b_info in bucket_totals.items()
        ],
        'category_breakdown': [
            {
                'category_id': c['category_id'],
                'category_name': c['category_name'],
                'board_id': c['board_id'],
                'board_name': c['board_name'],
                'income': float(c['income']),
                'expenses': float(c['expenses']),
                'budget': float(c['budget']),
                'tx_count': c['tx_count'],
                'budget_utilization_pct': round(float((c['expenses'] / c['budget']) * 100), 1) if c['budget'] > 0 else None,
            } for c in category_totals.values()
        ],
        'top_expenses': top_expenses_data,
    }, None, 200
