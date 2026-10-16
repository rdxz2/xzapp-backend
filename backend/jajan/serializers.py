from django.db.models import Max, Sum
from decimal import Decimal
from rest_framework import serializers
from .models import Board, MOB, Category, Transaction, UserSettings


class TransactionSerializer(serializers.ModelSerializer):
    type = serializers.ChoiceField(
        choices=['income', 'expense'],
        required=False,
        write_only=True
    )

    class Meta:
        model = Transaction
        fields = ['id', 'category', 'date', 'name', 'amount', 'is_paid', 'note', 'type', 'created_at', 'updated_at']
        read_only_fields = ['id', 'created_at', 'updated_at']

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        ret['type'] = 'income' if instance.amount >= 0 else 'expense'
        return ret

    def validate(self, data):
        category = data.get('category') or (self.instance.category if self.instance else None)
        tx_type = data.get('type')
        amount_val = data.get('amount') if 'amount' in data else (self.instance.amount if self.instance else Decimal('0.00'))

        # Check if this transaction is an expense
        is_expense = (tx_type == 'expense') or (tx_type is None and Decimal(str(amount_val)) < Decimal('0.00'))

        if is_expense and category:
            raw_amt = abs(Decimal(str(amount_val)))
            effective_cat_budget = category.monthly_budget + category.starting_balance
            if effective_cat_budget > Decimal('0.00'):
                tx_qs = category.transactions.filter(amount__lt=0)
                if self.instance:
                    tx_qs = tx_qs.exclude(id=self.instance.id)
                current_spent = abs(tx_qs.aggregate(total=Sum('amount'))['total'] or Decimal('0.00'))
                if current_spent + raw_amt > effective_cat_budget:
                    remaining = max(Decimal('0.00'), effective_cat_budget - current_spent)
                    raise serializers.ValidationError({
                        'amount': f"Transaction amount ({raw_amt}) exceeds remaining category budget ({remaining}). Category total budget: {effective_cat_budget}, spent: {current_spent}."
                    })

            # Check if board has a monthly_budget set (> 0)
            board_budget = category.mob.board.monthly_budget
            if board_budget > Decimal('0.00'):
                mob_tx_qs = Transaction.objects.filter(category__mob=category.mob, amount__lt=0)
                if self.instance:
                    mob_tx_qs = mob_tx_qs.exclude(id=self.instance.id)
                mob_current_spent = abs(mob_tx_qs.aggregate(total=Sum('amount'))['total'] or Decimal('0.00'))
                if mob_current_spent + raw_amt > board_budget:
                    mob_remaining = max(Decimal('0.00'), board_budget - mob_current_spent)
                    raise serializers.ValidationError({
                        'amount': f"Transaction amount ({raw_amt}) exceeds remaining monthly board budget ({mob_remaining}). Board monthly budget: {board_budget}, spent: {mob_current_spent}."
                    })

        return data

    def create(self, validated_data):
        tx_type = validated_data.pop('type', None)
        raw_amount = abs(Decimal(str(validated_data['amount'])))

        if tx_type == 'income':
            validated_data['amount'] = raw_amount
        elif tx_type == 'expense':
            validated_data['amount'] = -raw_amount
        elif Decimal(str(validated_data['amount'])) < Decimal('0.00'):
            validated_data['amount'] = -raw_amount
        else:
            validated_data['amount'] = raw_amount

        return super().create(validated_data)

    def update(self, instance, validated_data):
        tx_type = validated_data.pop('type', None)
        if 'amount' in validated_data or tx_type is not None:
            amount_val = validated_data.get('amount', instance.amount)
            raw_amount = abs(Decimal(str(amount_val)))
            if tx_type == 'income':
                validated_data['amount'] = raw_amount
            elif tx_type == 'expense':
                validated_data['amount'] = -raw_amount
            elif 'amount' in validated_data and Decimal(str(validated_data['amount'])) < Decimal('0.00'):
                validated_data['amount'] = -raw_amount
            else:
                validated_data['amount'] = raw_amount
        return super().update(instance, validated_data)


class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ['id', 'mob', 'name', 'order', 'monthly_budget', 'starting_balance', 'created_at']
        read_only_fields = ['id', 'created_at']

    def validate(self, data):
        monthly_budget = data.get('monthly_budget')
        if monthly_budget is None and self.instance:
            monthly_budget = self.instance.monthly_budget

        if monthly_budget is not None and monthly_budget < Decimal('0.00'):
            raise serializers.ValidationError({
                'monthly_budget': "Category budget cannot be negative."
            })

        starting_balance = data.get('starting_balance')
        if starting_balance is None and self.instance:
            starting_balance = self.instance.starting_balance
        elif starting_balance is None:
            starting_balance = Decimal('0.00')

        if starting_balance is not None and starting_balance < Decimal('0.00'):
            raise serializers.ValidationError({
                'starting_balance': "Starting balance cannot be negative."
            })

        mob = data.get('mob') or (self.instance.mob if self.instance else None)
        if mob and monthly_budget is not None:
            other_budgets_qs = Category.objects.filter(mob=mob)
            if self.instance:
                other_budgets_qs = other_budgets_qs.exclude(id=self.instance.id)
            other_budgets = other_budgets_qs.aggregate(total=Sum('monthly_budget'))['total'] or Decimal('0.00')

            if mob.income > Decimal('0.00') and (other_budgets + monthly_budget > mob.income):
                available = max(Decimal('0.00'), mob.income - other_budgets)
                raise serializers.ValidationError({
                    'monthly_budget': f"Total category budgets ({other_budgets + monthly_budget}) cannot exceed MOB income ({mob.income}). Available unallocated budget: {available}."
                })

        if self.instance:
            cur_mb = monthly_budget if monthly_budget is not None else self.instance.monthly_budget
            cur_sb = starting_balance if starting_balance is not None else self.instance.starting_balance
            total_quota = cur_mb + cur_sb
            if total_quota > Decimal('0.00'):
                spent = abs(self.instance.transactions.filter(amount__lt=0).aggregate(total=Sum('amount'))['total'] or Decimal('0.00'))
                if total_quota < spent:
                    raise serializers.ValidationError({
                        'monthly_budget': f"Total category budget ({total_quota}) cannot be less than already recorded expenses ({spent})."
                    })

        return data

    def create(self, validated_data):
        if 'order' not in validated_data or validated_data['order'] == 0:
            mob = validated_data.get('mob')
            if mob:
                max_order = Category.objects.filter(mob=mob).aggregate(Max('order'))['order__max']
                validated_data['order'] = (max_order + 1) if max_order is not None else 0
        return super().create(validated_data)


class MOBSerializer(serializers.ModelSerializer):
    categories = CategorySerializer(many=True, read_only=True)

    class Meta:
        model = MOB
        fields = ['id', 'board', 'mob_str', 'start_date', 'end_date', 'income', 'categories', 'created_at', 'updated_at']
        read_only_fields = ['id', 'start_date', 'end_date', 'created_at', 'updated_at']

    def validate_income(self, value):
        if self.instance:
            total_budgets = self.instance.categories.aggregate(total=Sum('monthly_budget'))['total'] or Decimal('0.00')
            if value < total_budgets:
                raise serializers.ValidationError(
                    f"Total income ({value}) cannot be less than the sum of existing category budgets ({total_budgets})."
                )
        return value


class BoardSerializer(serializers.ModelSerializer):
    class Meta:
        model = Board
        fields = [
            'id', 'user', 'name',
            'income', 'monthly_budget', 'created_at', 'updated_at'
        ]
        read_only_fields = ['id', 'user', 'created_at', 'updated_at']


class UserSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = UserSettings
        fields = [
            'expense_shade_min', 'expense_shade_max',
            'income_shade_min', 'income_shade_max',
            'updated_at',
        ]
        read_only_fields = ['updated_at']

    def validate(self, attrs):
        # Expense and income shading ranges are validated independently
        for prefix in ('expense', 'income'):
            min_field, max_field = f'{prefix}_shade_min', f'{prefix}_shade_max'
            shade_min = attrs.get(min_field, getattr(self.instance, min_field, Decimal('0.00')))
            shade_max = attrs.get(max_field, getattr(self.instance, max_field, Decimal('0.00')))
            if shade_min < 0:
                raise serializers.ValidationError({min_field: 'Minimum cannot be negative.'})
            if shade_max <= shade_min:
                raise serializers.ValidationError({max_field: 'Maximum must be greater than minimum.'})
        return attrs
