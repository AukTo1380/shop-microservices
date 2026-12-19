from decimal import Decimal

from rest_framework import serializers

from .models import Product


class ProductSerializer(serializers.ModelSerializer):
    sku = serializers.RegexField(r"^[A-Za-z0-9_-]{1,40}$")
    price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0.01"))

    class Meta:
        model = Product
        fields = ["sku", "name", "price", "stock"]

    def validate_sku(self, value):
        if Product.objects.filter(sku=value).exists():
            raise serializers.ValidationError("This SKU already exists.")
        return value


class ItemSerializer(serializers.Serializer):
    sku = serializers.CharField(max_length=40)
    quantity = serializers.IntegerField(min_value=1, max_value=1000)


class ReservationSerializer(serializers.Serializer):
    key = serializers.CharField(max_length=100)
    items = ItemSerializer(many=True, allow_empty=False, max_length=50)

    def validate_items(self, items):
        if len({i["sku"] for i in items}) != len(items):
            raise serializers.ValidationError("Each product may appear only once.")
        return items
