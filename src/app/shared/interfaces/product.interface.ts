export interface Color {
  id: string;
  nombre: string;
  codigoHex: string;
  imagen: string;
}

export interface Product {
  category: string;
  description: string;
  id: number | string;
  image: string;
  imageThumb?: string;
  imageMedium?: string;
  imageHash?: string | null;
  images?: string[];
  imageThumbs?: string[];
  imageMediums?: string[];
  imageMainIndex?: number;
  price: number;
  rating: {
    rate: number;
    count: number;
  };
  title: string;
  marca?: string;
  linea?: string;
  lineaId?: string;
  enOferta?: boolean;
  ofertaPorcentaje?: number;
  ofertaPrecio?: number;
  createdAt?: Date;
  iva?: boolean;
  ivaPercentage?: number;
  fichaTecnica?: Record<string, string>;
  unidades?: number;
  stock?: number;
  existencia?: number;
  estado?: 'disponible' | 'agotado';
  colorido?: boolean;
  colores?: Color[];
  codigo?: string;
  views?: number;
  purchases?: number;
  // Sellhub/source
  source?: 'local' | 'sellhub';
  externalCode?: string;
  sellhubCodigo?: string;
  sellhubPublished?: boolean;
  visible?: boolean;
  etiquetas?: string[];
  // Variants / groups
  productGroupId?: string;
  variantLabel?: string;
  variantKind?: 'color' | 'modelo' | 'presentacion' | 'otro';
  variantSort?: number;
  isGroupDefault?: boolean;
  variants?: Product[];
}

export interface ProductItemCart {
  cartKey?: string;
  product: Product;
  quantity: number;
  colorId?: string;
  colorNombre?: string;
  variantId?: string | number;
  variantLabel?: string;
}
