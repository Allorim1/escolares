import { Component, inject, signal, OnInit } from '@angular/core';

import { FormsModule } from '@angular/forms';
import { AuthService } from '../../shared/data-access/auth.service';
import { NotificationModalService } from '../../shared/ui/notification-modal/notification-modal.service';

@Component({
  selector: 'app-perfil',
  imports: [FormsModule],
  templateUrl: './perfil.html',
  styleUrl: './perfil.css',
})
export class Perfil implements OnInit {
  authService = inject(AuthService);
  private notificationModal = inject(NotificationModalService);

  editando = signal(false);
  guardando = signal(false);

  nombreCompleto = signal('');
  direccion = signal('');
  telefono = signal('');
  cedula = signal('');
  tipoPersona = signal<'natural' | 'juridica'>('natural');
  comentarios = signal('');

  ngOnInit() {
    this.cargarDatos();
  }

  cargarDatos() {
    const user = this.authService.currentUser();
    if (user) {
      this.nombreCompleto.set(user.nombreCompleto || '');
      this.direccion.set(user.direccion || '');
      this.telefono.set(user.telefono || '');
      this.cedula.set(user.cedula || '');
      this.tipoPersona.set(user.tipoPersona || 'natural');
      this.comentarios.set(user.comentarios || '');
    }
  }

  editar() {
    this.editando.set(true);
  }

  cancelar() {
    this.cargarDatos();
    this.editando.set(false);
  }

  guardar() {
    this.guardando.set(true);
    this.authService
      .updateProfile({
        nombreCompleto: this.nombreCompleto(),
        direccion: this.direccion(),
        telefono: this.telefono(),
        cedula: this.cedula(),
        tipoPersona: this.tipoPersona(),
        comentarios: this.comentarios(),
      })
      ?.subscribe({
        next: () => {
          this.guardando.set(false);
          this.editando.set(false);
          this.notificationModal.success('Perfil actualizado correctamente');
        },
        error: (err) => {
          this.guardando.set(false);
          console.error('Error guardando perfil:', err);
          this.notificationModal.error('Error al guardar el perfil');
        },
      });
  }
}
