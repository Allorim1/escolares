import { Injectable, inject, signal, computed } from '@angular/core';
import { Product } from '../../shared/interfaces/product.interface';
import { ProductsService, ProductPageResponse } from './products.service';
import { signalSlice } from 'ngxtension/signal-slice';
import { catchError, map, of, Subject, startWith, switchMap, Observable } from 'rxjs';

interface State {
  products: Product[];
  status: 'loading' | 'success' | 'error';
  page: number;
  total: number;
  totalPages: number;
  search: string;
  category: string;
  brand: string;
  sort: string;
  minPrice: number | null;
  maxPrice: number | null;
}

@Injectable({ providedIn: 'root' })
export class ProductsStateService {
  private productsService = inject(ProductsService);

  private initialState: State = {
    products: [],
    status: 'loading' as const,
    page: 1,
    total: 0,
    totalPages: 0,
    search: '',
    category: '',
    brand: '',
    sort: 'recent',
    minPrice: null,
    maxPrice: null,
  };

  readonly pageSize = 24;
  allProducts = signal<Product[]>([]); // compat: current page

  private loadTrigger$ = new Subject<void>();
  private filtersSig = signal({ search: '', category: '', brand: '', sort: 'recent', minPrice: null as number | null, maxPrice: null as number | null, page: 1 });

  private load$ = this.loadTrigger$.pipe(
    startWith(void 0),
    switchMap((): Observable<any> => {
      const s = this.filtersSig();
      return this.productsService.getProducts({
        page: s.page,
        limit: this.pageSize,
        search: s.search || undefined,
        category: s.category || undefined,
        brand: s.brand || undefined,
        sort: s.sort || undefined,
        minPrice: s.minPrice ?? undefined,
        maxPrice: s.maxPrice ?? undefined,
      }).pipe(
        map((res: ProductPageResponse) => {
          const products = Array.isArray(res?.products) ? res.products : [];
          this.allProducts.set(products);
          const total = Number((res as any)?.total ?? (res as any)?.pagination?.total ?? products.length);
          const totalPages = Number((res as any)?.totalPages ?? (res as any)?.pagination?.totalPages ?? Math.max(1, Math.ceil(total / this.pageSize)));
          return { products, status: 'success' as const, total, totalPages, page: Number((res as any)?.page ?? (res as any)?.pagination?.page ?? s.page) };
        }),
        catchError(() => of({ products: [], status: 'error' as const, total: 0, totalPages: 0 }))
      );
    })
  );

  state: any = signalSlice({
    initialState: this.initialState,
    sources: [this.load$],
    actionSources: {
      changePage: (state: any, action$: Observable<number>) => action$.pipe(map((delta) => {
        const next = Math.max(1, (state().page || 1) + delta);
        this.filtersSig.update(f => ({ ...f, page: next }));
        return { ...state(), page: next };
      })),
      setPage: (state: any, action$: Observable<number>) => action$.pipe(map((page) => {
        const next = Math.max(1, page);
        this.filtersSig.update(f => ({ ...f, page: next }));
        return { ...state(), page: next };
      })),
      setFilters: (state: any, action$: Observable<{ search?: string; category?: string; brand?: string; sort?: string; minPrice?: number|null; maxPrice?: number|null }>) => action$.pipe(map((f) => {
        const next = { ...this.filtersSig(), page: 1, search: f.search ?? state().search, category: f.category ?? state().category, brand: f.brand ?? state().brand, sort: f.sort ?? state().sort, minPrice: f.minPrice !== undefined ? f.minPrice : state().minPrice, maxPrice: f.maxPrice !== undefined ? f.maxPrice : state().maxPrice };
        this.filtersSig.set(next);
        return { ...state(), page: 1, search: next.search, category: next.category, brand: next.brand, sort: next.sort, minPrice: next.minPrice, maxPrice: next.maxPrice };
      })),
      reset: (state: any, action$: Observable<void>) => action$.pipe(map(() => {
        this.filtersSig.set({ search: '', category: '', brand: '', sort: 'recent', minPrice: null, maxPrice: null, page: 1 });
        return { ...state(), page: 1, search: '', category: '', brand: '', sort: 'recent', minPrice: null, maxPrice: null };
      })),
    },
  });

  hasPrev = computed(() => this.state().page > 1);
  hasNext = computed(() => this.state().page < this.state().totalPages);

  reset() { this.state.reset(); this.loadTrigger$.next(); }
  changePage(delta: number) { this.state.changePage(delta); this.loadTrigger$.next(); }
  setPage(page: number) { this.state.setPage(page); this.loadTrigger$.next(); }
  setFilters(f: { search?: string; category?: string; brand?: string; sort?: string; minPrice?: number|null; maxPrice?: number|null }) { this.state.setFilters(f); this.loadTrigger$.next(); }
  loadProducts() { this.loadTrigger$.next(); }
}
