import { Component, input, output, inject } from '@angular/core';
import { ProductItemCart } from '../../../shared/interfaces/product.interface';
import { CurrencyService } from '../../../shared/data-access/currency.service';

@Component({
  selector: 'app-cart-item',
  standalone: true,
  templateUrl: './cart-item.html',
  styleUrls: ['./cart-item.css', './cart-item.responsive.css'],
})
export class CartItem {
  currencyService = inject(CurrencyService);
  productCartItem = input.required<ProductItemCart>();

  remove = output<string>();
  increase = output<ProductItemCart>();
  decrease = output<ProductItemCart>();
  saveForLater = output<ProductItemCart['product']>();

  formatPrice(priceInUsd: number): string {
    return this.currencyService.formatPrice(priceInUsd);
  }

  cartKey(): string {
    const item = this.productCartItem();
    return item.cartKey || `${String(item.product.id)}::${String(item.variantId ?? item.colorId ?? item.product.id)}`;
  }
}
