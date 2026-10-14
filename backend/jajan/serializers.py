from django.db.models import Max, Sum
from decimal import Decimal
from rest_framework import serializers
from .models import Board, MOB, Category, Transaction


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

        if is_expense and category and category.monthly_budget > Decimal('0.00'):
            raw_amt = abs(Decimal(str(amount_val)))
            tx_qs = category.transactions.filter(amount__lt=0)
            if self.instance:
                tx_qs = tx_qs.exclude(id=self.instance.id)
            current_spent = abs(tx_qs.aggregate(total=Sum('amount'))['total'] or Decimal('0.00'))
            if current_spent + raw_amt > category.monthly_budget:
                remaining = max(Decimal('0.00'), category.monthly_budget - current_spent)
                raise serializers.ValidationError({
                    'amount': f"Transaction amount ({raw_amt}) exceeds remaining category budget ({remaining}). Category budget: {category.monthly_budget}, spent: {current_spent}."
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
        fields = ['id', 'mob', 'name', 'order', 'monthly_budget', 'created_at']
        read_only_fields = ['id', 'created_at']

    def validate(self, data):
        monthly_budget = data.get('monthly_budget')
        if monthly_budget is None and self.instance:
            monthly_budget = self.instance.monthly_budget

        if monthly_budget is not None and monthly_budget < Decimal('0.00'):
            raise serializers.ValidationError({
                'monthly_budget': "Category budget cannot be negative."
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

        if self.instance and monthly_budget is not None and monthly_budget > Decimal('0.00'):
            spent = abs(self.instance.transactions.filter(amount__lt=0).aggregate(total=Sum('amount'))['total'] or Decimal('0.00'))
            if monthly_budget < spent:
                raise serializers.ValidationError({
                    'monthly_budget': f"Category budget ({monthly_budget}) cannot be less than already recorded expenses ({spent})."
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
