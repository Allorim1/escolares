import { Injectable } from "@angular/core";
import { BaseHttpService } from "../../shared/data-access/base-http.service";
import { map, Observable } from "rxjs";
import { Product } from "../../shared/interfaces/product.interface";
import { shareReplay } from "rxjs/operators";

export interface ProductPageResponse {
  products: Product[];
  total?: number;
  page?: number;
  totalPages?: number;
}

@Injectable({
     providedIn: 'root'
 })
 export class ProductsService extends BaseHttpService {
   getProducts(params: { page?: number|string; limit?: number|string; search?: string; category?: string; brand?: string; source?: string; visible?: string; all?: string; sort?: string; minPrice?: number|string; maxPrice?: number|string } = {}): Observable<ProductPageResponse> {
     const clean: any = {};
     Object.entries(params).forEach(([k,v]) => { if (v !== undefined && v !== null && String(v).trim() !== '') clean[k] = String(v); });
     return this.http.get<ProductPageResponse>(`${this.apiUrl}/products`, { params: clean });
   }

   getProductFacets(params: { search?: string; category?: string; brand?: string; source?: string; visible?: string } = {}): Observable<any> {
     const clean: any = {};
     Object.entries(params).forEach(([k,v]) => { if (v !== undefined && v !== null && String(v).trim() !== '') clean[k] = String(v); });
     return this.http.get<any>(`${this.apiUrl}/products/facets`, { params: clean });
   }

  clearProductsCache(): void {}

   searchProducts(search: string): Observable<ProductPageResponse> {
     return this.http.get<ProductPageResponse>(`${this.apiUrl}/products`, {
       params: { search }
     });
   }

   getProduct(id: string): Observable<Product> {
     return this.http.get<Product>(`${this.apiUrl}/products/${id}`);
   }
 } 