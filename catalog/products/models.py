from django.db import models


class Product(models.Model):
    sku = models.CharField(max_length=40, unique=True)
    name = models.CharField(max_length=200)
    price = models.DecimalField(max_digits=12, decimal_places=2)
    stock = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["sku"]
        constraints = [models.CheckConstraint(condition=models.Q(price__gt=0), name="product_price_positive")]


class Reservation(models.Model):
    """Stock taken for one order. The unique key makes a retry harmless."""

    key = models.CharField(max_length=100, unique=True)
    items = models.JSONField()
    lines = models.JSONField()
    total = models.DecimalField(max_digits=20, decimal_places=2)
    created_at = models.DateTimeField(auto_now_add=True)
