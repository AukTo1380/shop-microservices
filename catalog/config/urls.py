from django.urls import path

from products import views

urlpatterns = [
    path("healthz", views.health),
    path("api/products", views.ProductList.as_view()),
    path("api/products/<str:sku>", views.ProductDetail.as_view()),
    path("internal/reservations", views.ReservationCreate.as_view()),
]
