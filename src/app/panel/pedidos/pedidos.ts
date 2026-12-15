import { Component, inject, signal, computed, OnInit, OnDestroy } from '@angular/core';
import { NotificationService } from '../../shared/data-access/notification.service';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { CurrencyPipe, DatePipe, CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { OrdersBackend, Order, OrderStatus, DeliveryLocation } from '../../backend/data-access/orders.backend';
import { HttpClient } from '@angular/common/http';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { AuthService } from '../../shared/data-access/auth.service';
import { io, Socket } from 'socket.io-client';

interface DeliveryPerson {
  _id?: string;
  id: string;
  nombre: string;
  telefono?: string;
  activo: boolean;
  fotoDNI?: string;
  createdAt: Date;
  updatedAt: Date;
}

interface OrderMessage {
  _id?: string;
  orderId: string;
  emisorId: string;
  emisorNombre: string;
  emisorRol: string;
  mensaje: string;
  leido: boolean;
  fecha: Date;
}

@Component({
  selector: 'app-pedidos',
  standalone: true,
  imports: [RouterLink, CurrencyPipe, DatePipe, CommonModule, FormsModule],
  templateUrl: './pedidos.html',
  styleUrls: ['./pedidos.css'],
})
export default class Pedidos implements OnInit, OnDestroy {
  private ordersBackend = inject(OrdersBackend);
  private notificationService = inject(NotificationService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private http = inject(HttpClient);
  private sanitizer = inject(DomSanitizer);
  authService = inject(AuthService);
  
  orders = signal<Order[]>([]);
  private previousOrders = new Map<string, Order>();
  loading = signal(true);
  selectedOrder = signal<Order | null>(null);

  // Modal de ficha técnica del repartidor
  showDeliveryPersonModal = signal(false);
  selectedDeliveryPerson = signal<DeliveryPerson | null>(null);
  deliveryPersonLoading = signal(false);

  // Ubicación del repartidor (se actualiza por socket y por polling)
  showLocationModal = signal(false);
  deliveryLocation = signal<DeliveryLocation | null>(null);
  locationLoading = signal(false);
  locationRefreshing = signal(false);
  locationError = signal('');
  private locationPollId: number | null = null;
  private locationOrderId: string | null = null;

  locationMapUrl = computed<SafeResourceUrl | null>(() => {
    const location = this.deliveryLocation()?.location;
    if (!location || typeof location.lat !== 'number' || typeof location.lng !== 'number') return null;
    const url = `https://maps.google.com/maps?q=${location.lat},${location.lng}&z=16&output=embed`;
    return this.sanitizer.bypassSecurityTrustResourceUrl(url);
  });

  get googleMapsUrl(): string {
    const location = this.deliveryLocation()?.location;
    if (!location) return '#';
    return `https://www.google.com/maps/search/?api=1&query=${location.lat},${location.lng}`;
  }

  get directionsUrl(): string | null {
    const origin = this.deliveryLocation()?.location;
    const destination = this.deliveryLocation()?.destination;
    if (!origin || !destination) return null;
    return `https://www.google.com/maps/dir/?api=1&origin=${origin.lat},${origin.lng}&destination=${destination.lat},${destination.lng}`;
  }

  // Mensajería del pedido
  showMessagesModal = signal(false);
  messages = signal<OrderMessage[]>([]);
  newMessage = signal('');
  isLoadingMessages = signal(false);
  isSendingMessage = signal(false);
  messagesError = signal('');
  private socket: Socket | null = null;
  private socketSetupDone = false;
  private currentMessagesRoomId: string | null = null;

  statusSteps: { status: OrderStatus; label: string; icon: string }[] = [
    { status: 'pendiente', label: 'Pedido recibido', icon: '📋' },
    { status: 'procesando', label: 'En proceso', icon: '⚙️' },
    { status: 'procesado', label: 'Aceptado por repartidor', icon: '🧾' },
    { status: 'enviado', label: 'En camino', icon: '🚚' },
    { status: 'entregado', label: 'Entregado', icon: '✅' },
  ];

  ngOnInit() {
    this.loadOrders();
    this.conectarSocket();
  }

  private handleOrderRealtime(data: any) {
    const id = data?.orderId || data?.order?.id;
    if (!id) { this.loadOrders(); return; }
    const orders = this.orders().map(o => {
      if (o.id !== id) return o;
      const next = { ...o, ...(data?.order || {}) };
      if (data?.status) next.status = data.status;
      if (data?.deliveryPersonId) next.deliveryPersonId = data.deliveryPersonId;
      if (data?.deliveryPersonName) next.deliveryPersonName = data.deliveryPersonName;
      return next;
    });
    this.orders.set(orders);
    const sel = this.selectedOrder();
    if (sel?.id === id) this.selectedOrder.set(orders.find(o => o.id === id) || sel);
  }

  private handleDeliveryLocation(data: any) {
    const lat = Number(data?.lat);
    const lng = Number(data?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    const deliveryPersonId = data?.deliveryPersonId as string | undefined;
    const orderId = data?.orderId as string | undefined;
    const location = { lat, lng, timestamp: new Date() };

    if (orderId) {
      this.applyLocationToOrder(orderId, location);
    } else if (deliveryPersonId) {
      const orders = this.orders().map(o => o.deliveryPersonId === deliveryPersonId ? { ...o, repartidorUbicacion: location } : o);
      this.orders.set(orders);
      const sel = this.selectedOrder();
      if (sel && sel.deliveryPersonId === deliveryPersonId) {
        const found = orders.find(o => o.id === sel.id);
        if (found) this.selectedOrder.set(found);
      }
    }

    const current = this.deliveryLocation();
    if (this.showLocationModal() && current && (!orderId || orderId === current.orderId)) {
      this.deliveryLocation.set({ ...current, location });
      this.locationError.set('');
    }
  }

  private applyLocationToOrder(orderId: string, location: { lat: number; lng: number; timestamp: Date | string }) {
    const normalized = {
      lat: location.lat,
      lng: location.lng,
      timestamp: location.timestamp instanceof Date ? location.timestamp : new Date(location.timestamp),
    };
    const orders = this.orders().map(o => o.id === orderId ? { ...o, repartidorUbicacion: normalized } : o);
    this.orders.set(orders);
    const sel = this.selectedOrder();
    if (sel?.id === orderId) {
      const found = orders.find(o => o.id === orderId);
      if (found) this.selectedOrder.set(found);
    }
  }

  canCancel(order: Order | null): boolean {
    return !!order && ['confirmar','pendiente'].includes(order.status);
  }

  async cancelMyOrder() {
    const order = this.selectedOrder();
    if (!order || !this.canCancel(order)) return;
    const ok = await (window.confirm ? Promise.resolve(window.confirm('¿Cancelar este pedido? Solo es posible en confirmar/pendiente.')) : Promise.resolve(false));
    if (!ok) return;
    this.ordersBackend.updateOrderStatus(order.id, 'cancelado', 'Cancelado por el cliente desde Mis pedidos').subscribe({
      next: (updated) => {
        this.orders.set(this.orders().map(o => o.id === updated.id ? updated : o));
        this.selectedOrder.set(updated);
        this.notificationService.success('Pedido cancelado', 'Tu pedido fue cancelado.');
      },
      error: (err) => this.notificationService.error('No se pudo cancelar', err?.error?.error || 'Intenta nuevamente')
    });
  }

  ngOnDestroy() {
    this.stopLocationPolling();
    this.desconectarSocket();
  }

  private conectarSocket() {
    const socketUrl = window.location.origin;

    try {
      this.socket = io(socketUrl, { transports: ['websocket'] });

      if (!this.socketSetupDone) {
        this.socketSetupDone = true;

        this.socket.on('connect', () => {
          console.log('WebSocket conectado');
          if (this.currentMessagesRoomId) {
            this.socket?.emit('join-order-messages-room', this.currentMessagesRoomId);
          }
        });

        this.socket.on('nuevo-mensaje-pedido', (data: OrderMessage) => {
          this.handleNewOrderMessage(data);
        });
        this.socket.on('pedido-estado-cambiado', (data: any) => this.handleOrderRealtime(data));
        this.socket.on('order-event', (data: any) => this.handleOrderRealtime(data));
        this.socket.on('pedido-asignado', (data: any) => this.handleOrderRealtime(data));
        this.socket.on('ubicacion_repartidor', (data: any) => this.handleDeliveryLocation(data));

        this.socket.on('disconnect', () => {
          console.log('WebSocket desconectado');
        });

        this.socket.on('connect_error', (error: Error) => {
          console.error('Error en WebSocket:', error);
        });
      }
    } catch (error) {
      console.error('Error al conectar WebSocket:', error);
    }
  }

  private desconectarSocket() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
      this.socketSetupDone = false;
      this.currentMessagesRoomId = null;
    }
  }

  private handleNewOrderMessage(data: OrderMessage) {
    const currentOrder = this.selectedOrder();
    if (currentOrder && currentOrder.id === data.orderId) {
      const currentMessages = this.messages();
      if (!currentMessages.some(m => m._id === data._id)) {
        this.messages.set([...currentMessages, data]);
      }
    }
  }

  private emitirMensajeOptimista(orderId: string, mensaje: string) {
    const user = this.authService.user();
    const tempId = `temp-${Date.now()}`;
    const optimisticMessage: OrderMessage = {
      _id: tempId,
      orderId,
      emisorId: user?.id || '',
      emisorNombre: user?.nombreCompleto || user?.username || 'Tú',
      emisorRol: user?.rol || 'cliente',
      mensaje,
      leido: false,
      fecha: new Date(),
    };
    this.messages.set([...this.messages(), optimisticMessage]);
  }

  loadOrders() {
    this.ordersBackend.getOrders().subscribe({
      next: (orders) => {
        this.orders.set(orders);
        // Check for status changes to show notifications
        orders.forEach(order => {
          const previousOrder = this.previousOrders.get(order.id);
          if (previousOrder && previousOrder.status !== order.status && order.status === 'pendiente') {
            this.notificationService.success(
              'Pedido Confirmado',
              'El pedido #' + order.id + ' ha sido confirmado y est\u00E1 pendiente de procesamiento'
            );
          }
          this.previousOrders.set(order.id, order);
        });
        this.loading.set(false);
        // After loading orders, check if there's a query param to open a specific order
        this.checkQueryParam();
      },
      error: (err) => {
        console.error('Error loading orders:', err);
        this.loading.set(false);
      },
    });
  }

  private checkQueryParam() {
    const orderId = this.route.snapshot.queryParamMap.get('orderId');
    if (orderId) {
      const order = this.orders().find(o => o.id === orderId);
      if (order) {
        this.selectOrder(order);
        // Clear the query param to avoid reopening on refresh
        this.router.navigate([], {
          relativeTo: this.route,
          queryParams: {},
          replaceUrl: true
        });
      }
    }
  }

  getStatusIndex(status: OrderStatus): number {
    return this.statusSteps.findIndex(s => s.status === status);
  }

   selectOrder(order: Order) {
     this.selectedOrder.set(order);
   }

  closeDetail() {
    this.selectedOrder.set(null);
  }

  canViewDeliveryLocation(order: Order | null): boolean {
    if (!order) return false;
    const location = order.repartidorUbicacion;
    if (location && location.lat != null && location.lng != null) return true;
    return !!order.deliveryPersonId && !['entregado', 'cancelado'].includes(order.status);
  }

  openLocationModal() {
    const order = this.selectedOrder();
    if (!order || !this.canViewDeliveryLocation(order)) return;

    this.stopLocationPolling();
    this.locationOrderId = order.id;
    this.deliveryLocation.set(null);
    this.locationError.set('');
    this.locationLoading.set(true);
    this.showLocationModal.set(true);

    this.loadDeliveryLocation();
    this.locationPollId = window.setInterval(() => this.loadDeliveryLocation(true), 15000);
  }

  closeLocationModal() {
    this.stopLocationPolling();
    this.showLocationModal.set(false);
    this.deliveryLocation.set(null);
    this.locationError.set('');
    this.locationOrderId = null;
  }

  refreshLocation() {
    this.loadDeliveryLocation();
  }

  private stopLocationPolling() {
    if (this.locationPollId !== null) {
      window.clearInterval(this.locationPollId);
      this.locationPollId = null;
    }
  }

  private loadDeliveryLocation(silent = false) {
    const orderId = this.locationOrderId;
    if (!orderId) return;

    if (silent) this.locationRefreshing.set(true);
    else this.locationLoading.set(true);

    this.ordersBackend.getDeliveryLocation(orderId).subscribe({
      next: (data) => {
        this.deliveryLocation.set(data);
        this.locationLoading.set(false);
        this.locationRefreshing.set(false);
        this.locationError.set('');
        if (data.location) this.applyLocationToOrder(orderId, data.location);
      },
      error: (err) => {
        this.locationLoading.set(false);
        this.locationRefreshing.set(false);
        this.locationError.set(err?.error?.error || 'No se pudo cargar la ubicación');
      },
    });
  }

  getStatusLabel(status: OrderStatus): string {
    if (status === 'cancelado') return 'Cancelado';
    if (status === 'confirmar') return 'Por confirmar';
    const step = this.statusSteps.find(s => s.status === status);
    return step?.label || status;
  }

  getStatusIcon(status: OrderStatus): string {
    if (status === 'cancelado') return '❌';
    if (status === 'confirmar') return '⏳';
    const step = this.statusSteps.find(s => s.status === status);
    return step?.icon || '📦';
  }

  isCancelled(order: Order | null): boolean { return order?.status === 'cancelado'; }
  getCurrentStepIndex(order: Order | null): number {
    if (!order) return -1;
    if (order.status === 'cancelado') {
      const last = [...(order.historial || [])].reverse().find(h => h.status !== 'cancelado');
      return this.getStatusIndex((last?.status as OrderStatus) || 'pendiente');
    }
    if (order.status === 'confirmar') return -1;
    return this.getStatusIndex(order.status);
  }

  openDeliveryPersonModal(deliveryPersonId: string) {
    if (!deliveryPersonId) return;
    this.deliveryPersonLoading.set(true);
    this.http.get<DeliveryPerson>(`/api/delivery/${deliveryPersonId}`).subscribe({
      next: (person) => {
        this.selectedDeliveryPerson.set(person);
        this.showDeliveryPersonModal.set(true);
        this.deliveryPersonLoading.set(false);
      },
      error: (err) => {
        console.error('Error loading delivery person:', err);
        this.deliveryPersonLoading.set(false);
      }
    });
  }

  closeDeliveryPersonModal() {
    this.showDeliveryPersonModal.set(false);
    this.selectedDeliveryPerson.set(null);
  }

  openMessagesModal() {
    const order = this.selectedOrder();
    if (!order) return;
    this.currentMessagesRoomId = order.id;
    this.showMessagesModal.set(true);
    this.messagesError.set('');
    this.newMessage.set('');
    this.loadMessages(order.id);

    if (this.socket && this.socket.connected) {
      this.socket.emit('join-order-messages-room', order.id);
    }
  }

  closeMessagesModal() {
    const order = this.selectedOrder();
    if (order && this.socket && this.socket.connected) {
      this.socket.emit('leave-order-messages-room', order.id);
    }
    this.currentMessagesRoomId = null;
    this.showMessagesModal.set(false);
    this.messages.set([]);
    this.newMessage.set('');
    this.messagesError.set('');
  }

  loadMessages(orderId: string) {
    this.isLoadingMessages.set(true);
    this.messagesError.set('');
    
    this.http.get<OrderMessage[]>(`/api/order-messages/order/${orderId}`).subscribe({
      next: (messages) => {
        const normalized = messages.map(m => ({ ...m, _id: typeof m._id === 'string' ? m._id : String(m._id || '') }));
        this.messages.set(normalized);
        this.isLoadingMessages.set(false);
      },
      error: (err) => {
        console.error('Error cargando mensajes:', err);
        this.isLoadingMessages.set(false);
        this.messagesError.set(err.error?.error || 'Error al cargar mensajes');
      }
    });
  }

  sendMessage() {
    const order = this.selectedOrder();
    const message = this.newMessage().trim();
    
    if (!order || !message) return;
    
    this.isSendingMessage.set(true);
    this.messagesError.set('');
    
    this.emitirMensajeOptimista(order.id, message);
    this.newMessage.set('');
    
    this.http.post(`/api/order-messages/order/${order.id}`, { mensaje: message }).subscribe({
      next: () => {
        this.isSendingMessage.set(false);
      },
      error: (err) => {
        console.error('Error enviando mensaje:', err);
        this.isSendingMessage.set(false);
        this.messagesError.set(err.error?.error || 'Error al enviar mensaje');
      }
    });
  }

  formatMessageTime(date: Date | string): string {
    const d = new Date(date);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return 'Ahora';
    if (diffMins < 60) return `${diffMins}m`;
    if (diffHours < 24) return `${diffHours}h`;
    if (diffDays < 7) return `${diffDays}d`;
    
    return d.toLocaleDateString('es-VE', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  hasUnreadMessages(order: Order): boolean {
    const userId = this.authService.user()?.id || '';
    return order.mensajes?.some(m => !m.leido && m.emisorId !== userId) || false;
  }
}
