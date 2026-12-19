from django.db import IntegrityError, transaction

from .models import Product, Reservation


class ReservationError(Exception):
    def __init__(self, code, detail, status):
        super().__init__(detail)
        self.code, self.detail, self.status = code, detail, status


def _replay(reservation, items):
    if reservation.items != items:
        raise ReservationError("key_reused", "This key was used with different items.", 422)
    return reservation, False


def reserve(key, items):
    """Take stock for every item, or for none of them. Returns (reservation, created)."""
    items = sorted(({"sku": i["sku"], "quantity": i["quantity"]} for i in items), key=lambda i: i["sku"])
    try:
        return _reserve(key, items)
    except IntegrityError:  # another request with the same key and other items finished first
        return _replay(Reservation.objects.get(key=key), items)


@transaction.atomic
def _reserve(key, items):
    # Lock rows in SKU order so two orders with the same products cannot deadlock.
    skus = [i["sku"] for i in items]
    products = {p.sku: p for p in Product.objects.select_for_update().filter(sku__in=skus).order_by("sku")}

    # Checked after locking: a parallel retry has committed by now.
    existing = Reservation.objects.filter(key=key).first()
    if existing:
        return _replay(existing, items)

    lines, total = [], 0
    for item in items:
        product = products.get(item["sku"])
        if product is None:
            raise ReservationError("unknown_product", f"Unknown product: {item['sku']}", 404)
        if product.stock < item["quantity"]:
            raise ReservationError("out_of_stock", f"Not enough stock: {item['sku']}", 409)
        line_total = product.price * item["quantity"]
        total += line_total
        product.stock -= item["quantity"]
        product.save(update_fields=["stock"])
        lines.append({**item, "name": product.name, "price": str(product.price), "total": str(line_total)})
    return Reservation.objects.create(key=key, items=items, lines=lines, total=total), True
