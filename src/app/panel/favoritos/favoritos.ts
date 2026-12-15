import { Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';

import { FavoritesService } from '../../shared/data-access/favorites.service';
import { CartStateService } from '../../shared/data-access/cart-state.service';
import { CurrencyService } from '../../shared/data-access/currency.service';
import { NotificationService } from '../../shared/data-access/notification.service';
import { ProductsService } from '../../products/data-access/products.service';
import { Product } from '../../shared/interfaces/product.interface';

@Component({
  selector: 'app-favoritos',
  standalone: true,
  imports: [RouterLink],
  template: `
    <div class="favorites-page">
      <div class="page-header">
        <div>
          <p class="eyebrow">Tu cuenta</p>
          <h1>Mis favoritos</h1>
          <p class="subtitle">Guarda los productos que te gustan y vuelve a ellos cuando quieras.</p>
        </div>
        <span class="count-pill">{{ favoritosIds().length }} {{ favoritosIds().length === 1 ? 'producto' : 'productos' }}</span>
      </div>

      @if (loading()) {
        <div class="state-card">
          <div class="spinner" aria-hidden="true"></div>
          <p>Cargando tus favoritos...</p>
        </div>
      } @else if (favoritosProducts().length === 0) {
        <div class="state-card empty">
          <div class="empty-icon" aria-hidden="true">
            <svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
            </svg>
          </div>
          <h2>Aún no tienes favoritos</h2>
          <p>Explora la tienda y marca con el corazón los productos que quieras guardar.</p>
          <a routerLink="/products" class="btn-primary">Explorar productos</a>
        </div>
      } @else {
        <div class="favorites-grid">
          @for (product of favoritosProducts(); track product.id) {
            <article class="fav-card">
              <a class="fav-image-wrap" [routerLink]="['/products', product.id]">
                <img [src]="imageOf(product)" [alt]="product.title" class="fav-image" loading="lazy" />
                @if (isOutOfStock(product)) {
                  <span class="badge out">Agotado</span>
                } @else if (product.enOferta) {
                  <span class="badge offer">Oferta</span>
                }
              </a>

              <div class="fav-body">
                <p class="fav-category">{{ product.category || 'Producto' }}</p>
                <a class="fav-title" [routerLink]="['/products', product.id]">{{ product.title }}</a>

                <div class="fav-price-row">
                  <span class="fav-price" [innerHTML]="formatPrice(effectivePrice(product))"></span>
                  @if (product.enOferta && product.price > effectivePrice(product)) {
                    <span class="fav-old-price" [innerHTML]="formatPrice(product.price)"></span>
                  }
                </div>

                <div class="fav-actions">
                  <button class="btn-cart" (click)="addToCart(product)" [disabled]="isOutOfStock(product)">
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                      <circle cx="9" cy="21" r="1"></circle><circle cx="20" cy="21" r="1"></circle>
                      <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path>
                    </svg>
                    {{ isOutOfStock(product) ? 'No disponible' : 'Agregar al carrito' }}
                  </button>

                  <button class="btn-remove" (click)="remove(product.id)" title="Quitar de favoritos" aria-label="Quitar de favoritos">
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>
                    </svg>
                  </button>
                </div>
              </div>
            </article>
          }
        </div>
      }
    </div>
  `,
  styles: [
    `
      .favorites-page { max-width: 1100px; margin: 0 auto; padding: 0.5rem 0 2rem; }
      :host-context([data-theme='dark']) .eyebrow,
      :host-context([data-theme='dark']) .count-pill,
      :host-context([data-theme='dark']) .fav-price,
      :host-context([data-theme='dark']) .fav-title:hover { color: #7db3ff; }
      :host-context([data-theme='dark']) .count-pill { background: #1b2c45; }
      :host-context([data-theme='dark']) .state-card,
      :host-context([data-theme='dark']) .fav-card { background: #1d2733; border-color: #2f3d4d; }
      :host-context([data-theme='dark']) .state-card.empty h2,
      :host-context([data-theme='dark']) .fav-title,
      :host-context([data-theme='dark']) .fav-category { color: #e8eef6; }
      :host-context([data-theme='dark']) .fav-image-wrap { background: #243140; }
      :host-context([data-theme='dark']) .btn-cart { background: #2f6fc4; }
      .page-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; margin-bottom: 1.5rem; flex-wrap: wrap; }
      .eyebrow { margin: 0 0 0.25rem; font-size: 0.78rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #1d63c1; }
      h1 { margin: 0; font-size: 2rem; color: #1f2d3d; line-height: 1.2; }
      .subtitle { margin: 0.5rem 0 0; color: #64748b; font-size: 0.98rem; }
      .count-pill { background: #eef4ff; color: #1d63c1; padding: 0.5rem 0.9rem; border-radius: 999px; font-weight: 700; font-size: 0.85rem; white-space: nowrap; }

      .state-card { background: #f8fafc; border: 1px solid #e5eaf1; border-radius: 16px; padding: 3rem 1.5rem; text-align: center; color: #475569; }
      .state-card.empty h2 { margin: 0.75rem 0 0.4rem; color: #1f2d3d; font-size: 1.35rem; }
      .state-card.empty p { margin: 0 0 1.25rem; color: #64748b; }
      .empty-icon { width: 72px; height: 72px; border-radius: 50%; background: #fff1f2; color: #e11d48; display: inline-flex; align-items: center; justify-content: center; }
      .spinner { width: 36px; height: 36px; border: 3px solid #e2e8f0; border-top-color: #1d63c1; border-radius: 50%; margin: 0 auto 1rem; animation: spin 0.8s linear infinite; }
      @keyframes spin { to { transform: rotate(360deg); } }

      .favorites-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 1.25rem; }
      .fav-card { background: #fff; border: 1px solid #e8edf3; border-radius: 16px; overflow: hidden; display: flex; flex-direction: column; transition: transform .18s ease, box-shadow .18s ease; }
      .fav-card:hover { transform: translateY(-3px); box-shadow: 0 10px 28px rgba(15, 23, 42, 0.08); }

      .fav-image-wrap { position: relative; display: block; aspect-ratio: 1 / 1; background: #f6f8fb; overflow: hidden; }
      .fav-image { width: 100%; height: 100%; object-fit: contain; padding: 1rem; transition: transform .25s ease; }
      .fav-card:hover .fav-image { transform: scale(1.03); }
      .badge { position: absolute; top: 12px; left: 12px; padding: 0.35rem 0.65rem; border-radius: 999px; font-size: 0.72rem; font-weight: 800; text-transform: uppercase; letter-spacing: .03em; }
      .badge.out { background: #475569; color: #fff; }
      .badge.offer { background: #16a34a; color: #fff; }

      .fav-body { padding: 1rem 1rem 1.1rem; display: flex; flex-direction: column; gap: 0.35rem; flex: 1; }
      .fav-category { margin: 0; font-size: 0.74rem; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: #7b8a9a; }
      .fav-title { color: #1f2d3d; font-size: 1rem; font-weight: 700; line-height: 1.35; text-decoration: none; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; min-height: 2.7em; }
      .fav-title:hover { color: #1d63c1; }
      .fav-price-row { display: flex; align-items: baseline; gap: 0.55rem; margin-top: 0.25rem; min-height: 1.8rem; }
      .fav-price { font-size: 1.2rem; font-weight: 800; color: #1d63c1; }
      .fav-old-price { font-size: 0.9rem; color: #94a3b8; text-decoration: line-through; }

      .fav-actions { display: flex; gap: 0.6rem; margin-top: auto; padding-top: 0.85rem; }
      .btn-cart { flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 0.5rem; padding: 0.75rem 0.9rem; background: #1d63c1; color: #fff; border: none; border-radius: 10px; font-size: 0.88rem; font-weight: 700; cursor: pointer; transition: background .2s ease; }
      .btn-cart:hover:not(:disabled) { background: #164d96; }
      .btn-cart:disabled { background: #cbd5e1; color: #64748b; cursor: not-allowed; }
      .btn-remove { width: 44px; height: 44px; flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; border: 1px solid #fecaca; background: #fff5f5; color: #e11d48; border-radius: 10px; cursor: pointer; transition: all .2s ease; }
      .btn-remove:hover { background: #e11d48; color: #fff; border-color: #e11d48; }

      .btn-primary { display: inline-block; padding: 0.8rem 1.4rem; background: #1d63c1; color: #fff; text-decoration: none; border-radius: 10px; font-weight: 700; }
      .btn-primary:hover { background: #164d96; }

      @media (max-width: 640px) {
        h1 { font-size: 1.65rem; }
        .favorites-grid { grid-template-columns: 1fr; }
      }
    `,
  ],
})
export class Favoritos {
  private favoritesService = inject(FavoritesService);
  private cartState = inject(CartStateService).state;
  private currencyService = inject(CurrencyService);
  private notificationService = inject(NotificationService);
  private productsService = inject(ProductsService);

  favoritosIds = this.favoritesService.favoritos;
  loading = signal(false);
  private loadedProducts = signal<Product[]>([]);
  private lastLoadedKey = '';

  favoritosProducts = computed(() => {
    const ids = this.favoritosIds();
    const map = new Map(this.loadedProducts().map((p) => [String(p.id), p]));
    return ids.map((id) => map.get(String(id))).filter((p): p is Product => !!p);
  });

  constructor() {
    effect(() => {
      const ids = this.favoritosIds();
      const key = ids.map(String).join('|');
      if (key === this.lastLoadedKey) return;
      this.lastLoadedKey = key;
      this.loadProducts(ids);
    });
  }

  private loadProducts(ids: (number | string)[]) {
    if (!ids.length) {
      this.loadedProducts.set([]);
      this.loading.set(false);
      return;
    }
    this.loading.set(true);
    const requests = ids.map((id) =>
      this.productsService.getProduct(String(id)).pipe(catchError(() => of(null)))
    );
    forkJoin(requests).subscribe({
      next: (products) => {
        this.loadedProducts.set(products.filter((p): p is Product => !!p && !!p.id));
        this.loading.set(false);
      },
      error: () => {
        this.loadedProducts.set([]);
        this.loading.set(false);
      },
    });
  }

  formatPrice(priceInUsd: number): string {
    return this.currencyService.formatPrice(priceInUsd);
  }

  effectivePrice(product: Product): number {
    if (product.enOferta && (product.ofertaPrecio ?? 0) > 0) return Number(product.ofertaPrecio);
    return Number(product.price) || 0;
  }

  imageOf(product: Product): string {
    return product.imageMedium || product.image || (product.images?.[0] ?? '') || 'https://via.placeholder.com/400x400?text=Producto';
  }

  isOutOfStock(product: Product): boolean {
    const stock = Number(product.unidades ?? product.stock ?? product.existencia ?? 0);
    return product.estado === 'agotado' || stock <= 0;
  }

  addToCart(product: Product) {
    if (this.isOutOfStock(product)) return;
    this.cartState.add({ product, quantity: 1 });
    this.notificationService.success('Producto agregado', `${product.title} se ha agregado a tu carrito.`);
  }

  remove(productId: number | string) {
    this.favoritesService.toggleFavorito(productId);
    this.notificationService.info('Favoritos', 'Producto quitado de favoritos.');
  }
}
