import hmac

from django.conf import settings
from django.db import connection
from django.http import JsonResponse
from rest_framework import generics
from rest_framework.permissions import SAFE_METHODS, BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Product
from .serializers import ProductSerializer, ReservationSerializer
from .services import ReservationError, reserve


def _token_ok(request, header, expected):
    return hmac.compare_digest(request.headers.get(header, "").encode(), expected.encode())


class AdminWritesOnly(BasePermission):
    def has_permission(self, request, view):
        return request.method in SAFE_METHODS or _token_ok(request, "X-Admin-Token", settings.ADMIN_TOKEN)


class InternalOnly(BasePermission):
    def has_permission(self, request, view):
        return _token_ok(request, "X-Internal-Token", settings.INTERNAL_TOKEN)


def health(request):
    with connection.cursor() as cursor:
        cursor.execute("SELECT 1")
    return JsonResponse({"status": "ok"})


class ProductList(generics.ListCreateAPIView):
    queryset = Product.objects.all()
    serializer_class = ProductSerializer
    permission_classes = [AdminWritesOnly]


class ProductDetail(generics.RetrieveAPIView):
    queryset = Product.objects.all()
    serializer_class = ProductSerializer
    lookup_field = "sku"


class ReservationCreate(APIView):
    permission_classes = [InternalOnly]

    def post(self, request):
        serializer = ReservationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            reservation, created = reserve(**serializer.validated_data)
        except ReservationError as error:
            return Response({"code": error.code, "detail": error.detail}, status=error.status)
        body = {"key": reservation.key, "lines": reservation.lines, "total": f"{reservation.total:.2f}"}
        return Response(body, status=201 if created else 200)
