import { Injectable, Signal, inject } from '@angular/core';
import { ProductItemCart } from '../interfaces/product.interface';
import { signalSlice } from 'ngxtension/signal-slice';
import { StorageService } from './storage.service';
import { Observable, map } from 'rxjs';

interface State {
  products: ProductItemCart[];
  loaded: boolean;
}

function cartKeyOf(item: Partial<ProductItemCart> | any): string {
  const pid = item?.product?.id ?? item?.id ?? '';
  const variant = item?.variantId ?? item?.colorId ?? item?.product?.id ?? '';
  return `${String(pid)}::${String(variant)}`;
}

@Injectable({
  providedIn: 'root',
})
export class CartStateService {
  private _storageService = inject(StorageService);
  private lastAddTime: Map<string, number> = new Map<string, number>();
  private readonly DEBOUNCE_MS = 300;

  private initialState: State = {
    products: [],
    loaded: false,
  };

  loadProducts$ = this._storageService
    .loadProducts()
    .pipe(map((products) => ({ products: (products || []).map((p: any) => ({ ...p, cartKey: p.cartKey || cartKeyOf(p) })), loaded: true })));

  state = signalSlice({
    initialState: this.initialState,
    sources: [this.loadProducts$],
    selectors: (state) => ({
      count: () =>
        state().products.reduce((acc, product) => acc + product.quantity, 0),
      price: () => {
        return state().products.reduce(
          (acc, product) => acc + (Number(product.product.price) || 0) * product.quantity,
          0,
        );
      },
    }),
    actionSources: {
      add: (state, action$: Observable<ProductItemCart>) =>
        action$.pipe(map((product) => this.add(state, product))),
      remove: (state, action$: Observable<string | number>) =>
        action$.pipe(map((id) => this.remove(state, id))),
      update: (state, action$: Observable<ProductItemCart>) =>
        action$.pipe(map((product) => this.update(state, product))),
      clear: (state, action$: Observable<void>) =>
        action$.pipe(map(() => this.clear())),
    },
    effects: (state) => ({
      load: () => {
        if (state().loaded) {
          this._storageService.saveProducts(state().products);
        }
      },
    }),
  });

  private add(state: Signal<State>, product: ProductItemCart) {
    const key = cartKeyOf(product);
    const now = Date.now();
    const lastAdd = this.lastAddTime.get(key) || 0;
    if (now - lastAdd < this.DEBOUNCE_MS) {
      return { products: state().products };
    }
    this.lastAddTime.set(key, now);

    const isInCart = state().products.find((p) => (p.cartKey || cartKeyOf(p)) === key);
    if (!isInCart) {
      return {
        products: [...state().products, { ...product, cartKey: key, quantity: Math.max(1, Number(product.quantity) || 1) }],
      };
    }

    return {
      products: state().products.map((p) =>
        (p.cartKey || cartKeyOf(p)) === key
          ? { ...p, quantity: p.quantity + (Number(product.quantity) || 1) }
          : p
      ),
    };
  }

  private remove(state: Signal<State>, id: string | number) {
    const key = String(id);
    return {
      products: state().products.filter((product) => (product.cartKey || cartKeyOf(product)) !== key && String(product.product.id) !== key),
    };
  }

  private update(state: Signal<State>, product: ProductItemCart) {
    const key = cartKeyOf(product);
    const products = state().products.map((productInCart) => {
      if ((productInCart.cartKey || cartKeyOf(productInCart)) === key) {
        return { ...productInCart, ...product, cartKey: key, quantity: product.quantity };
      }
      return productInCart;
    });
    return { products };
  }

  private clear() {
    return { products: [] };
  }
}
