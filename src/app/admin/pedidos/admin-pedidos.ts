import { Component, inject, signal, OnInit, OnDestroy, ViewChild, ElementRef } from '@angular/core';
import { NotificationService } from '../../shared/data-access/notification.service';
import { NotificationModalService } from '../../shared/ui/notification-modal/notification-modal.service';
import { EmptyStateComponent } from '../../shared/ui/empty-state/empty-state';
import { SkeletonComponent } from '../../shared/ui/skeleton/skeleton';
import { StatusBadgeComponent } from '../../shared/ui/status-badge/status-badge';
import { AuthService, User } from '../../shared/data-access/auth.service';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { io, Socket } from 'socket.io-client';
import { OrdersBackend, Order, OrderMessage } from '../../backend/data-access/orders.backend';
import { GoogleMapsService } from '../../shared/services/google-maps.service';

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

 interface RepartidorUser {
   id: string;
   deliveryPersonId?: string;
   nombreCompleto?: string;
   username: string;
   telefono?: string;
   activo?: boolean;
   createdAt: string | Date;
   updatedAt: string | Date;
 }

interface CompraNotificacion {
  tipo: 'compra';
  titulo: string;
  mensaje: string;
  pedidoId: string;
  cliente: string;
  fecha: Date;
  imagenProducto?: string;
}

@Component({
  selector: 'app-admin-pedidos',
  standalone: true,
  imports: [CommonModule, FormsModule, EmptyStateComponent, SkeletonComponent, StatusBadgeComponent],
  templateUrl: './admin-pedidos.html',
  styleUrl: './admin-pedidos.css',
})
export class AdminPedidos implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private notificationService = inject(NotificationService);
  private notificationModal = inject(NotificationModalService);
  authService = inject(AuthService);
  private ordersBackend = inject(OrdersBackend);
  private mapsService = inject(GoogleMapsService);
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private socket: Socket | null = null;
  private socketSetupDone = false;
  private currentMessagesRoomId: string | null = null;

  orders = signal<Order[]>([]);
  loading = signal(true);
  selectedOrder = signal<Order | null>(null);
  filterStatus = signal('todos');
  queueFilter = signal<'todos'|'sin_asignar'|'reasignar'|'incidencia'>('todos');
  searchTerm = signal('');
  paginaActual = signal(1);
  readonly pageSize = 8;
  imageModalOpen = signal(false);
  modalImageUrl = signal('');
  now = signal(Date.now());

  // Modal de cancelación
  showCancelModal = signal(false);
  cancelReason = signal('');
  supervisorKey = signal('');
  cancelError = signal('');
  isCancelling = signal(false);
  hasSupervisorKey = signal(false);

  // Modal de subida de factura
  showFacturaModal = signal(false);
  facturaError = signal('');
  isUploadingFactura = signal(false);
  // Drag & drop
  dragActive = signal(false);
  facturaFile = signal<File | null>(null);
  facturaPreview = signal<string | null>(null);

  // Mapa
  @ViewChild('orderMapContainer', { static: false }) orderMapContainer!: ElementRef;
  private map: google.maps.Map | null = null;
  private repartidorMarker: google.maps.Marker | null = null;
  private directionsRenderer: google.maps.DirectionsRenderer | null = null;

// Modal de asignar repartidor
    showAssignDeliveryModal = signal(false);
    deliveryPersons = signal<DeliveryPerson[]>([]);
    repartidorUsers = signal<DeliveryPerson[]>([]);
    selectedDeliveryPersonId = signal('');
    assignDeliveryError = signal('');
  assignDeliveryReason = signal('');
    isAssigningDelivery = signal(false);
    loadingDeliveryPersons = signal(false);

// Modal de ficha técnica del repartidor
    showDeliveryPersonModal = signal(false);
    selectedDeliveryPerson = signal<DeliveryPerson | null>(null);

  // Modal de mapa del pedido
  openOrderMapModal = signal<{ lat: number; lng: number; repartidorLat?: number; repartidorLng?: number } | null>(null);

  // Mensajería del pedido
  showMessagesModal = signal(false);
  messages = signal<OrderMessage[]>([]);
  newMessage = signal('');
  isLoadingMessages = signal(false);
  isSendingMessage = signal(false);
  messagesError = signal('');
  showIncidentModal = signal(false);
  incidentType = signal<'cliente_ausente'|'direccion_incorrecta'|'rechazo'|'danado'|'otro'>('otro');
  incidentReason = signal('');
  incidentNote = signal('');
  incidentResolution = signal<'reprogramar'|'devolver'|'cancelar'|''>('');
  incidentError = signal('');
  isReportingIncident = signal(false);

  statusOptions = [
    { value: 'todos', label: 'Todos' },
    { value: 'confirmar', label: 'Por confirmar' },
    { value: 'pendiente', label: 'Pendiente' },
    { value: 'procesando', label: 'Procesando' },
    { value: 'procesado', label: 'Aceptado repartidor' },
    { value: 'enviado', label: 'Enviado' },
    { value: 'entregado', label: 'Entregado' },
    { value: 'cancelado', label: 'Cancelado' },
  ];

  statusColors: Record<string, string> = {
    confirmar: '#ffc107',
    pendiente: '#17a2b8',
    procesando: '#6f42c1',
    procesado: '#0ea5e9',
    enviado: '#007bff',
    entregado: '#28a745',
    cancelado: '#dc3545',
  };



private tienePermisosAdmin(user: User | null): boolean {
      if (!user) return false;
      if (user.rol === 'root' || user.isAdmin) {
       return true;
     }
    
    // Verificar permisos específicos que otorgan acceso al panel admin
    const permisosAdmin = [
      'pedidos_ver', 'facturas_registrar',
      'chat_ver',
      'inicio_gestionar', 'productos_gestionar',
      'marcas_ver', 'lineas_ver', 'ofertas_ver', 'usuarios_gestionar', 
      'roles_gestionar', 'manuales_ver'
    ];
    
    if (user.permisos && Array.isArray(user.permisos)) {
      return user.permisos.some((p: string) => permisosAdmin.includes(p));
    }
    
    return false;
  }

  ngOnInit() {
    const user = this.authService.user();
    this.hasSupervisorKey.set(this.tienePermisosAdmin(user));
    this.loadOrders();
    this.conectarSocket();
    // Actualizar cada minuto para contador
    this.intervalId = setInterval(() => {
      this.now.set(Date.now());
    }, 60000);
  }

  ngOnDestroy() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
    }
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
          const userId = this.authService.user()?.id;
          if (userId) {
            this.socket?.emit('join-orders-room', userId);
          }
          if (this.currentMessagesRoomId) {
            this.socket?.emit('join-order-messages-room', this.currentMessagesRoomId);
          }
        });
        
        this.socket.on('notificacion-compra', (data: CompraNotificacion) => {
          this.mostrarNotificacionCompra(data);
        });
        
        this.socket.on('actualizacion_pedido', () => {
          this.loadOrders();
        });
        
        this.socket.on('ubicacion_repartidor', (data: { deliveryPersonId: string; lat: number; lng: number }) => {
          this.handleDeliveryLocationUpdate(data);
        });
        
        this.socket.on('nuevo-mensaje-pedido', (data: OrderMessage) => {
          this.handleNewOrderMessage(data);
        });
        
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

private mostrarNotificacionCompra(notificacion: CompraNotificacion) {
     this.notificationService.show({
       title: notificacion.titulo,
       message: notificacion.mensaje,
       type: 'info',
       duration: 5000,
       icon: '🛒'
     });
     
     // Actualizar la lista de pedidos
     this.loadOrders();
   }

  private handleDeliveryLocationUpdate(data: { deliveryPersonId: string; lat: number; lng: number }) {
      // Update the selected order's repartidorUbicacion if it matches
      const currentOrder = this.selectedOrder();
      if (currentOrder && currentOrder.deliveryPersonId === data.deliveryPersonId) {
        const updatedOrder = {
          ...currentOrder,
          repartidorUbicacion: {
            lat: data.lat,
            lng: data.lng,
            timestamp: new Date()
          }
        };
        this.selectedOrder.set(updatedOrder);
        
        // Update map if it's open for this order
        if (this.openOrderMapModal() && this.map) {
          this.updateMapWithNewLocation(data.lat, data.lng);
        }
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
      emisorRol: user?.rol || 'admin',
      mensaje,
      leido: false,
      fecha: new Date(),
    };
    this.messages.set([...this.messages(), optimisticMessage]);
  }

private async updateMapWithNewLocation(lat: number, lng: number) {
     if (!this.map || !this.orderMapContainer?.nativeElement) return;
     
     const coords = this.openOrderMapModal();
     if (!coords) return;
     
     try {
       await this.mapsService.loadApi();
       
       const repartidorPosition = { lat, lng };
       const clientePosition = { lat: coords.lat, lng: coords.lng };
       
       // Clear previous marker
       if (this.repartidorMarker) {
         this.repartidorMarker.setMap(null);
       }
       
       // Update marker position
       this.repartidorMarker = this.mapsService.createMarker({
         position: repartidorPosition,
         map: this.map,
         title: 'Repartidor',
       });
       
       // Recalculate route
       const directionsService = this.mapsService.createDirectionsService();
       this.directionsRenderer?.setMap(null);
       this.directionsRenderer = new google.maps.DirectionsRenderer({
         map: this.map,
         suppressMarkers: false,
         polylineOptions: {
           strokeColor: '#4285F4',
           strokeWeight: 5,
         },
       });
       
       directionsService.route(
         {
           origin: repartidorPosition,
           destination: clientePosition,
           travelMode: google.maps.TravelMode.DRIVING,
         },
         (result: google.maps.DirectionsResult, status: string) => {
           if (status === 'OK' && result) {
             this.directionsRenderer?.setDirections(result);
             
             // Ajustar vista del mapa para mostrar ambas ubicaciones con padding
             const bounds = this.mapsService.createLatLngBounds();
             bounds.extend(repartidorPosition);
             bounds.extend(clientePosition);
             this.map?.fitBounds(bounds, 80);
           }
         }
       );
     } catch (error) {
       console.error('Error updating map with new location:', error);
     }
   }

		  loadOrders() {
		    this.loading.set(true);
		    this.ordersBackend.getOrders().subscribe({
		      next: (orders: Order[]) => {
		        this.orders.set(orders);
		        this.loading.set(false);
		      },
		      error: (err: HttpErrorResponse) => {
		        console.error('Error loading orders:', err);
		        this.loading.set(false);
		        this.notificationService.error(
		          'Error al cargar pedidos',
		          err.message || 'No se pudieron cargar los pedidos. Por favor intente nuevamente.'
		        );
		      }
		    });
		  }

		  get filteredOrders(): Order[] {
		    try {
		      const orders = this.orders();
		      if (!Array.isArray(orders)) return [];
		      
		      let result = [...orders];
		      if (this.filterStatus() !== 'todos') {
		        result = result.filter(o => o.status === this.filterStatus());
		      }
		      const term = this.searchTerm().trim().toLowerCase();
		      if (term) {
		        result = result.filter(o =>
		          o.nombre?.toLowerCase().includes(term) ||
		          o.cedula?.toLowerCase().includes(term) ||
		          o.telefono?.toLowerCase().includes(term) ||
		          (o.id && o.id.toLowerCase().includes(term))
		        );
		      }
		      return result;
		    } catch (error) {
		      console.error('Error filtering orders:', error);
		      return [];
		    }
		  }

  get totalPaginasPedidos(): number {
    return Math.max(1, Math.ceil(this.filteredOrders.length / this.pageSize));
  }

  get pedidosPaginados(): Order[] {
    const page = Math.min(this.paginaActual(), this.totalPaginasPedidos);
    const start = (page - 1) * this.pageSize;
    return this.filteredOrders.slice(start, start + this.pageSize);
  }

  irPaginaPedidos(p: number) {
    const page = Math.max(1, Math.min(p, this.totalPaginasPedidos));
    this.paginaActual.set(page);
  }

  onFilterStatusChange(status: string) {
    this.filterStatus.set(status);
    this.paginaActual.set(1);
  }

  onQueueFilterChange(queue: 'todos'|'sin_asignar'|'reasignar'|'incidencia') {
    this.queueFilter.set(queue);
    this.paginaActual.set(1);
  }

  onSearchTermChange(term: string) {
    this.searchTerm.set(term);
    this.paginaActual.set(1);
  }

  getStatusTone(status: string): 'success'|'warning'|'danger'|'info'|'neutral' {
    switch (status) {
      case 'entregado': return 'success';
      case 'cancelado': return 'danger';
      case 'procesando':
      case 'procesado':
      case 'enviado': return 'info';
      case 'confirmar':
      case 'pendiente': return 'warning';
      default: return 'neutral';
    }
  }

	  selectOrder(order: Order) {
	    this.selectedOrder.set(order);
	  }

  closeDetail() {
    this.selectedOrder.set(null);
  }

  onStatusClick(status: string) {
    if (status === 'cancelado') {
      this.openCancelModal();
    } else {
      this.updateStatus(this.selectedOrder()!.id, status);
    }
  }

   updateStatus(orderId: string, newStatus: string) {
      const order = this.selectedOrder();
      const wasConfirmed = order && order.status === 'confirmar';
      this.ordersBackend.updateOrderStatus(orderId, newStatus as any, '').subscribe({
        next: (updatedOrder) => {
          this.loadOrders();
          if (wasConfirmed && newStatus === 'pendiente') {
            this.notificationService.success('Pedido confirmado', 'El pedido #' + orderId.slice(-8) + ' fue confirmado.');
          } else {
            this.notificationService.success('Pedidos', 'Estado actualizado');
          }
          if (this.selectedOrder()?.id === orderId) this.selectedOrder.set(updatedOrder);
        },
        error: (err) => this.notificationModal.fromHttpError(err, 'Error al actualizar estado'),
      });
    }

  getStatusLabel(status: string): string {
    const opt = this.statusOptions.find(o => o.value === status);
    return opt?.label || status;
  }

  hasComprobante(order: Order): boolean {
    return !!order.fotoComprobante;
  }

  getPaymentMethodLabel(method: string): string {
    const labels: Record<string, string> = {
      'zelle': 'Zelle',
      'efectivo': 'Efectivo',
      'transferencia': 'Transferencia',
      'pago_movil': 'Pago Móvil',
    };
    return labels[method] || method;
  }

	  formatDate(date: Date | string): string {
	    const d = new Date(date);
	    return d.toLocaleDateString('es-VE', {
	      day: '2-digit',
	      month: '2-digit',
	      year: 'numeric',
	      hour: '2-digit',
	      minute: '2-digit'
	    });
	  }

		  getOrderCountByStatus(status: string): number {
		    const orders = this.orders();
		    if (!Array.isArray(orders)) return 0;
		    if (status === 'todos') return orders.length;
		    return orders.filter(o => o.status === status).length;
		  }

  private readonly orderTransitions: Record<string, string[]> = {
    confirmar: ['pendiente', 'cancelado'],
    pendiente: ['procesando', 'cancelado'],
    procesando: ['procesado', 'enviado', 'cancelado'],
    procesado: ['enviado', 'procesando', 'cancelado'],
    enviado: ['entregado', 'cancelado'],
    entregado: [],
    cancelado: [],
  };

  isStatusDisabled(statusValue: string): boolean {
    const currentStatus = this.selectedOrder()?.status;
    if (!currentStatus || statusValue === 'todos') return true;
    if (currentStatus === statusValue) return true;
    const allowed = this.orderTransitions[currentStatus] || [];
    if (!allowed.includes(statusValue)) return true;
    if (statusValue === 'entregado' && !this.selectedOrder()?.facturaImage) return true;
    return false;
  }

  getTimeInProgress(order: Order): string {
    const endDate = (order.status === 'entregado' || order.status === 'cancelado')
      ? new Date(order.updatedAt)
      : new Date(this.now());
    
    const startDate = new Date(order.createdAt);
    const diffMs = endDate.getTime() - startDate.getTime();
    
    const days = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
    
    if (days > 0) {
      return `${days}d ${hours}h`;
    } else if (hours > 0) {
      return `${hours}h ${minutes}m`;
    } else {
      return `${minutes}m`;
    }
  }

  openImageModal(url: string) {
    this.modalImageUrl.set(url);
    this.imageModalOpen.set(true);
  }

  closeImageModal() {
    this.imageModalOpen.set(false);
    this.modalImageUrl.set('');
  }

  openCancelModal() {
    this.showCancelModal.set(true);
    this.cancelReason.set('');
    this.supervisorKey.set('');
    this.cancelError.set('');
  }

  closeCancelModal() {
    this.showCancelModal.set(false);
  }

   cancelOrderWithSupervisor() {
      const order = this.selectedOrder();
      const motivo = this.cancelReason().trim();
      const clave = this.supervisorKey().trim();
      if (!motivo) { this.cancelError.set('Por favor ingresa un motivo de cancelación'); return; }
      if (!clave) { this.cancelError.set('Por favor ingresa la clave de supervisor'); return; }
      if (!order) return;
      this.isCancelling.set(true);
      this.cancelError.set('');
      this.ordersBackend.cancelOrderAuthorized(order.id, motivo, clave).subscribe({
        next: (updatedOrder) => {
          this.isCancelling.set(false);
          this.closeCancelModal();
          this.loadOrders();
          if (this.selectedOrder()?.id === order.id) this.selectedOrder.set(updatedOrder);
          this.notificationService.success('Pedidos', 'Pedido cancelado correctamente');
        },
        error: (err: HttpErrorResponse) => {
          this.isCancelling.set(false);
          this.cancelError.set(err.error?.error || 'Error al cancelar pedido');
        }
      });
    }

  // --- Factura ---
  openFacturaModal() {
    this.showFacturaModal.set(true);
    this.facturaError.set('');
    this.facturaFile.set(null);
    this.facturaPreview.set(null);
    this.dragActive.set(false);
  }

  closeFacturaModal() {
    this.showFacturaModal.set(false);
  }

  onDragEnter(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.dragActive.set(true);
  }

  onDragLeave(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.dragActive.set(false);
  }

  onDragOver(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy';
    }
  }

  onDrop(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.dragActive.set(false);

    if (event.dataTransfer?.files && event.dataTransfer.files.length > 0) {
      const file = event.dataTransfer.files[0];
      if (file.type.startsWith('image/')) {
        this.handleFacturaFile(file);
      } else {
        this.facturaError.set('Solo se permiten archivos de imagen');
      }
    }
  }

   onFileSelected(event: Event) {
      const input = event.target as HTMLInputElement;
      if (input.files && input.files.length > 0) {
        const file = input.files[0];
        if (file.type.startsWith('image/')) {
          this.handleFacturaFile(file);
        } else {
          this.facturaError.set('Solo se permiten archivos de imagen');
        }
        input.value = '';
      }
    }

  private handleFacturaFile(file: File) {
    this.facturaError.set('');
    const reader = new FileReader();
    reader.onload = (e) => {
      const result = e.target?.result;
      if (typeof result === 'string') {
        this.facturaPreview.set(result);
        this.facturaFile.set(file);
      }
    };
    reader.readAsDataURL(file);
  }

    uploadFactura() {

      const order = this.selectedOrder();

      const preview = this.facturaPreview();

      if (!preview) { this.facturaError.set('Selecciona una imagen para subir'); return; }

      if (!order) return;

      this.isUploadingFactura.set(true);

      this.facturaError.set('');

      this.ordersBackend.uploadFactura(order.id, preview).subscribe({

        next: (updatedOrder) => {

          this.isUploadingFactura.set(false);

          this.closeFacturaModal();

          this.loadOrders();

          if (this.selectedOrder()?.id === order.id) this.selectedOrder.set(updatedOrder);

          this.notificationService.success('Pedidos', 'Factura subida correctamente');

        },

        error: (err: HttpErrorResponse) => {

          this.isUploadingFactura.set(false);

          this.facturaError.set(err.error?.error || 'Error al subir factura');

        }

      });

    }

  // --- Asignar repartidor ---
  loadDeliveryPersons() {
    this.loadingDeliveryPersons.set(true);
    this.http.get<DeliveryPerson[]>('/api/delivery').subscribe({
      next: (persons) => {
        this.deliveryPersons.set(persons);
        this.loadRepartidorUsers();
      },
      error: (err) => {
        console.error('Error loading delivery persons:', err);
        this.loadingDeliveryPersons.set(false);
      },
    });
  }

  loadRepartidorUsers() {
    this.http.get<RepartidorUser[]>('/api/users?role=repartidor').subscribe({
      next: (users) => {
        const repartidores = users.map(user => {
          const deliveryPersonId = user.deliveryPersonId || user.id;
          return {
            id: deliveryPersonId,
            nombre: user.nombreCompleto || user.username,
            telefono: user.telefono,
            activo: user.activo !== undefined ? user.activo : true,
            createdAt: new Date(user.createdAt),
            updatedAt: new Date(user.updatedAt)
          };
        });
        this.repartidorUsers.set(repartidores);
        this.loadingDeliveryPersons.set(false);
      },
      error: (err) => {
        console.error('Error loading repartidor users:', err);
        this.loadingDeliveryPersons.set(false);
      },
    });
  }

  getAvailableDeliveryPersons(): DeliveryPerson[] {
    const combined = [
      ...this.deliveryPersons(),
      ...this.repartidorUsers()
    ];

    const seen = new Set<string>();

    return combined.filter((person) => {
      const key = person.id || person.nombre;
      if (!person.activo || !key || seen.has(key)) {
        return false;
      }

      seen.add(key);
      return true;
    });
  }

  openAssignDeliveryModal() {
    this.showAssignDeliveryModal.set(true);
    this.assignDeliveryError.set('');
    this.assignDeliveryReason.set('');
    this.selectedDeliveryPersonId.set(this.selectedOrder()?.deliveryPersonId || '');
    if (this.deliveryPersons().length === 0) this.loadDeliveryPersons();
  }

  closeAssignDeliveryModal() {
    this.showAssignDeliveryModal.set(false);
    this.assignDeliveryReason.set('');
  }

  assignDeliveryPerson() {
    const order = this.selectedOrder();
    const selectedId = this.selectedDeliveryPersonId();
    if (!selectedId) { this.assignDeliveryError.set('Por favor selecciona un repartidor'); return; }
    if (!order) return;
    const selectedPerson = this.getAvailableDeliveryPersons().find(p => p.id === selectedId);
    if (!selectedPerson) { this.assignDeliveryError.set('Repartidor no encontrado'); return; }
    const isReassign = !!order.deliveryPersonId && order.deliveryPersonId !== selectedId;
    const motivo = this.assignDeliveryReason().trim();
    if (isReassign && !motivo) { this.assignDeliveryError.set('Indica el motivo de reasignación'); return; }

    this.isAssigningDelivery.set(true);
    this.assignDeliveryError.set('');
    this.ordersBackend.assignDelivery(order.id, selectedPerson.id, selectedPerson.nombre, motivo).subscribe({
      next: (updatedOrder) => {
        this.isAssigningDelivery.set(false);
        this.closeAssignDeliveryModal();
        this.loadOrders();
        if (this.selectedOrder()?.id === order.id) this.selectedOrder.set(updatedOrder);
        this.notificationService.success('Pedidos', isReassign ? 'Repartidor reasignado correctamente' : 'Repartidor asignado correctamente');
      },
      error: (err: HttpErrorResponse) => {
        this.isAssigningDelivery.set(false);
        this.assignDeliveryError.set(err.error?.error || 'Error al asignar repartidor');
      }
    });
  }

  openDeliveryPersonModal(personId: string) {
    const person = this.getAvailableDeliveryPersons().find(p => p.id === personId);
    if (person) {
      this.selectedDeliveryPerson.set(person);
      this.showDeliveryPersonModal.set(true);
    } else {
      this.loadingDeliveryPersons.set(true);
      this.http.get<DeliveryPerson>(`/api/delivery/${personId}`).subscribe({
        next: (p) => {
          this.loadingDeliveryPersons.set(false);
          this.selectedDeliveryPerson.set(p);
          this.showDeliveryPersonModal.set(true);
        },
        error: (err) => {
          this.loadingDeliveryPersons.set(false);
          console.error('Error loading delivery person:', err);
          this.notificationService.error('Error', 'No se pudo cargar la ficha del repartidor');
        }
      });
    }
  }

closeDeliveryPersonModal() {
     this.showDeliveryPersonModal.set(false);
     this.selectedDeliveryPerson.set(null);
   }

  openIncidentModal() { this.showIncidentModal.set(true); this.incidentReason.set(''); this.incidentNote.set(''); this.incidentType.set('otro'); this.incidentResolution.set(''); this.incidentError.set(''); }
  closeIncidentModal() { this.showIncidentModal.set(false); }
  reportIncident() {
    const order = this.selectedOrder();
    if (!order) return;
    const reason = this.incidentReason().trim();
    if (!reason) { this.incidentError.set('Indica el motivo de la incidencia'); return; }
    this.isReportingIncident.set(true); this.incidentError.set('');
    this.ordersBackend.reportIncident(order.id, { type: this.incidentType(), reason, note: this.incidentNote().trim() || undefined, resolution: this.incidentResolution() || undefined }).subscribe({
      next: (updated) => { this.isReportingIncident.set(false); this.closeIncidentModal(); this.loadOrders(); this.selectedOrder.set(updated); this.notificationService.success('Pedidos', 'Incidencia registrada'); },
      error: (err) => { this.isReportingIncident.set(false); this.incidentError.set(err?.error?.error || 'No se pudo registrar incidencia'); }
    });
  }

   closeOrderMapModal() {
     this.openOrderMapModal.set(null);
     // Limpiar mapa
     this.map = null;
     
     // Clear markers using setMap for both Marker and AdvancedMarkerElement
     if (this.repartidorMarker) {
       this.repartidorMarker.setMap(null);
       this.repartidorMarker = null;
     }
     
     if (this.directionsRenderer) {
       this.directionsRenderer.setMap(null);
       this.directionsRenderer = null;
     }
   }

  openOrderMap(clienteLat: number, clienteLng: number, repartidorLat?: number, repartidorLng?: number) {
    if (!clienteLat || !clienteLng) {
      this.notificationService.error('Error', 'No hay coordenadas disponibles para este pedido');
      return;
    }

    // Si hay ubicación del repartidor, mostrar ruta; si no, solo la ubicación del cliente
    if (repartidorLat && repartidorLng) {
      this.openOrderMapModal.set({ lat: clienteLat, lng: clienteLng, repartidorLat, repartidorLng });
    } else {
      this.openOrderMapModal.set({ lat: clienteLat, lng: clienteLng });
    }
    
    // Inicializar mapa después de que el modal se muestre
    setTimeout(() => {
      const coords = this.openOrderMapModal();
      if (coords) {
        this.initOrderMap(coords);
      }
    }, 150);
  }

  private async initOrderMap(coords: { lat: number; lng: number; repartidorLat?: number; repartidorLng?: number }) {
      if (!this.orderMapContainer?.nativeElement) return;
      
      try {
        await this.mapsService.loadApi();
        
        const clientePosition = { lat: coords.lat, lng: coords.lng };
        
        if (!this.map) {
          // Initialize map centered on repartidor if available, otherwise client
          const initialCenter = coords.repartidorLat && coords.repartidorLng 
            ? { lat: coords.repartidorLat, lng: coords.repartidorLng }
            : clientePosition;
            
          this.map = this.mapsService.createMap(this.orderMapContainer.nativeElement, {
            center: initialCenter,
            zoom: 12,
          });
          this.directionsRenderer = new google.maps.DirectionsRenderer({
            map: this.map,
            suppressMarkers: false,
          });
        }
        
        // Si hay ubicación del repartidor, calcular ruta
        if (coords.repartidorLat && coords.repartidorLng) {
          const repartidorPosition = { lat: coords.repartidorLat, lng: coords.repartidorLng };
          
          // Limpiar marcadores anteriores
          if (this.repartidorMarker) {
            this.repartidorMarker.setMap(null);
          }
          
          // Crear marcador del repartidor
          this.repartidorMarker = this.mapsService.createMarker({
            position: repartidorPosition,
            map: this.map,
            title: 'Repartidor',
          });
          
          // Calcular y mostrar ruta
          this.directionsRenderer?.setMap(null);
          this.directionsRenderer = new google.maps.DirectionsRenderer({
            map: this.map,
            suppressMarkers: false,
            polylineOptions: {
              strokeColor: '#4285F4',
              strokeWeight: 5,
            },
          });
          
          const directionsService = this.mapsService.createDirectionsService();
          directionsService.route(
            {
              origin: repartidorPosition,
              destination: clientePosition,
              travelMode: google.maps.TravelMode.DRIVING,
            },
            (result: google.maps.DirectionsResult, status: string) => {
              if (status === 'OK' && result) {
                this.directionsRenderer?.setDirections(result);
                
                // Ajustar vista del mapa para mostrar ambas ubicaciones con padding
                const bounds = this.mapsService.createLatLngBounds();
                bounds.extend(repartidorPosition);
                bounds.extend(clientePosition);
                this.map?.fitBounds(bounds, 50);
              }
            }
          );
        } else {
          // Solo mostrar ubicación del cliente
          this.directionsRenderer?.setMap(null);
          this.map?.setCenter(clientePosition);
          this.map?.setZoom(16);
        }
      } catch (error) {
        console.error('Error loading map:', error);
        this.notificationService.error('Error', 'No se pudo cargar el mapa');
      }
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
        
        if (messages.length > 0) {
          this.http.put(`/api/order-messages/order/${orderId}/leer`, {}).subscribe({
            error: (err) => console.error('Error marcando mensajes como leídos:', err)
          });
        }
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

  getUnreadMessagesCount(order: Order): number {
    return order.mensajes?.filter(m => !m.leido && m.emisorId !== this.authService.user()?.id).length || 0;
  }
 }
