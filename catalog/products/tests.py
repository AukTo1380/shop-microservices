from concurrent.futures import ThreadPoolExecutor

from django.conf import settings
from django.db import connection, connections
from django.test import TestCase, TransactionTestCase, skipUnlessDBFeature

from .models import Product, Reservation
from .services import ReservationError, reserve

ADMIN = {"X-Admin-Token": settings.ADMIN_TOKEN}
INTERNAL = {"X-Internal-Token": settings.INTERNAL_TOKEN}


class ProductApiTests(TestCase):
    def post(self, body, headers=ADMIN):
        return self.client.post("/api/products", body, content_type="application/json", headers=headers)

    def test_create_and_read(self):
        res = self.post({"sku": "TEA-1", "name": "Green tea", "price": "120.50", "stock": 4})
        self.assertEqual(res.status_code, 201)
        self.assertEqual(self.client.get("/api/products/TEA-1").json()["price"], "120.50")
        self.assertEqual(self.client.get("/api/products").json()["count"], 1)

    def test_writes_need_the_admin_token(self):
        for headers in ({}, {"X-Admin-Token": "wrong"}):
            self.assertEqual(self.post({"sku": "A", "name": "A", "price": "1"}, headers).status_code, 403)

    def test_bad_products_are_rejected(self):
        for change in ({"price": "0"}, {"price": "-5"}, {"price": "1.234"}, {"stock": -1}, {"sku": "a b"}):
            body = {"sku": "A", "name": "A", "price": "1", "stock": 1, **change}
            self.assertEqual(self.post(body).status_code, 400, change)

    def test_duplicate_sku(self):
        body = {"sku": "A", "name": "A", "price": "1"}
        self.assertEqual(self.post(body).status_code, 201)
        self.assertEqual(self.post(body).status_code, 400)


class ReservationTests(TestCase):
    def setUp(self):
        Product.objects.create(sku="A", name="A", price="0.10", stock=5)
        Product.objects.create(sku="B", name="B", price="20.00", stock=1)

    def stock(self, sku):
        return Product.objects.get(sku=sku).stock

    def test_total_is_exact(self):
        reservation, created = reserve("k1", [{"sku": "A", "quantity": 3}])
        self.assertTrue(created)
        self.assertEqual(str(reservation.total), "0.30")
        self.assertEqual(self.stock("A"), 2)

    def test_retry_takes_stock_once(self):
        items = [{"sku": "A", "quantity": 2}, {"sku": "B", "quantity": 1}]
        reserve("k1", items)
        _, created = reserve("k1", list(reversed(items)))
        self.assertFalse(created)
        self.assertEqual(self.stock("A"), 3)

    def test_all_or_nothing(self):
        with self.assertRaises(ReservationError) as ctx:
            reserve("k1", [{"sku": "A", "quantity": 1}, {"sku": "B", "quantity": 2}])
        self.assertEqual(ctx.exception.code, "out_of_stock")
        self.assertEqual(self.stock("A"), 5)
        self.assertFalse(Reservation.objects.exists())

    def test_key_with_other_items(self):
        reserve("k1", [{"sku": "A", "quantity": 1}])
        with self.assertRaises(ReservationError) as ctx:
            reserve("k1", [{"sku": "A", "quantity": 2}])
        self.assertEqual(ctx.exception.code, "key_reused")

    def test_endpoint_needs_the_internal_token(self):
        body = {"key": "k", "items": [{"sku": "A", "quantity": 1}]}
        url = "/internal/reservations"
        self.assertEqual(self.client.post(url, body, content_type="application/json").status_code, 403)
        res = self.client.post(url, body, content_type="application/json", headers=INTERNAL)
        self.assertEqual((res.status_code, res.json()["total"]), (201, "0.10"))


class ConcurrencyTests(TransactionTestCase):
    @skipUnlessDBFeature("has_select_for_update")
    def test_parallel_orders_never_oversell(self):
        Product.objects.create(sku="A", name="A", price="1.00", stock=5)

        def buy(n):
            try:
                reserve(f"k{n}", [{"sku": "A", "quantity": 1}])
                return True
            except ReservationError:
                return False
            finally:
                connections.close_all()

        with ThreadPoolExecutor(10) as pool:
            results = list(pool.map(buy, range(20)))
        self.assertEqual(results.count(True), 5, connection.vendor)
        self.assertEqual(Product.objects.get(sku="A").stock, 0)

    @skipUnlessDBFeature("has_select_for_update")
    def test_parallel_retries_take_stock_once(self):
        Product.objects.create(sku="A", name="A", price="1.00", stock=5)

        def retry(_):
            try:
                return reserve("same", [{"sku": "A", "quantity": 2}])[1]
            finally:
                connections.close_all()

        with ThreadPoolExecutor(8) as pool:
            results = list(pool.map(retry, range(8)))
        self.assertEqual(results.count(True), 1)
        self.assertEqual(Product.objects.get(sku="A").stock, 3)
