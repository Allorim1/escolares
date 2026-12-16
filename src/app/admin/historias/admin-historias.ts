import { Component, OnInit, signal, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HistoriasService, Historia } from '../../shared/data-access/historias.service';
import { NotificationModalService } from '../../shared/ui/notification-modal/notification-modal.service';
import { catchError, of, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-admin-historias',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './admin-historias.html',
  styleUrl: './admin-historias.css',
})
export class AdminHistoriasComponent implements OnInit {
  private historiasService = inject(HistoriasService);
  private notifications = inject(NotificationModalService);
  private cdr = inject(ChangeDetectorRef);

  historias = signal<Historia[]>([]);
  loading = signal(true);
  saving = signal(false);
  uploading = signal(false);
  error = signal<string | null>(null);
  editingId = signal<string | null>(null);

  form: Partial<Historia> & { titulo: string; mediaUrl: string; mediaTipo: 'image' | 'video'; activa: boolean; orden: number } = this.emptyForm();

  selectedFileName = signal<string>('');

  ngOnInit(): void {
    this.load();
  }

  emptyForm() {
    return {
      titulo: '',
      mediaUrl: '',
      mediaTipo: 'image' as const,
      posterUrl: '',
      link: '',
      linkLabel: '',
      bg: 'linear-gradient(135deg,#1d63c1,#4aace7)',
      orden: 0,
      activa: true,
    };
  }

  load() {
    this.loading.set(true);
    this.error.set(null);
    this.historiasService.getHistoriasAdmin().pipe(
      timeout(10000),
      catchError((err) => {
        console.error('Error loading historias:', err);
        this.error.set('No se pudieron cargar las historias.');
        return of([] as Historia[]);
      })
    ).subscribe((data) => {
      this.historias.set(data || []);
      this.loading.set(false);
      this.cdr.detectChanges();
    });
  }

  resolveMediaUrl(url?: string): string {
    if (!url) return '';
    if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('/banner') || url.startsWith('/primera') || url.startsWith('/segunda') || url.startsWith('/ubicacion')) return url;
    if (url.startsWith('/uploads')) {
      return `${environment.apiUrl.replace(/\/+$/, '')}${url}`;
    }
    return url;
  }

  onFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    const maxBytes = 30 * 1024 * 1024;
    if (file.size > maxBytes) {
      this.notifications.error('El archivo supera 30MB. Usa un video corto o una imagen optimizada.');
      input.value = '';
      return;
    }

    const isVideo = file.type.startsWith('video/');
    const isImage = file.type.startsWith('image/');
    if (!isVideo && !isImage) {
      this.notifications.error('Formato no permitido. Usa imagen (jpg/png/webp) o video (mp4/webm).');
      input.value = '';
      return;
    }

    this.uploading.set(true);
    this.selectedFileName.set(file.name);
    this.historiasService.uploadMedia(file).pipe(
      timeout(120000),
      catchError((err) => {
        console.error('Error uploading historia media:', err);
        this.notifications.error(err?.error?.error || 'No se pudo subir el archivo.');
        return of(null);
      })
    ).subscribe((res) => {
      this.uploading.set(false);
      if (res?.url) {
        this.form.mediaUrl = res.url;
        this.form.mediaTipo = res.mediaTipo;
      }
      input.value = '';
      this.cdr.detectChanges();
    });
  }

  guardar() {
    if (!this.form.titulo?.trim()) { this.notifications.error('El título es obligatorio.'); return; }
    if (!this.form.mediaUrl?.trim()) { this.notifications.error('Sube una imagen o video para la historia.'); return; }

    this.saving.set(true);
    const payload = {
      titulo: this.form.titulo!.trim(),
      mediaUrl: this.form.mediaUrl!.trim(),
      mediaTipo: (this.form.mediaTipo || 'image') as 'image' | 'video',
      posterUrl: this.form.posterUrl?.trim() || undefined,
      link: this.form.link?.trim() || undefined,
      linkLabel: this.form.linkLabel?.trim() || undefined,
      bg: this.form.bg?.trim() || undefined,
      orden: Number(this.form.orden) || 0,
      activa: this.form.activa !== false,
    };

    const req$ = this.editingId()
      ? this.historiasService.actualizarHistoria(this.editingId()!, payload)
      : this.historiasService.crearHistoria(payload as Omit<Historia, 'id' | 'createdAt' | 'updatedAt'>);

    req$.pipe(
      timeout(15000),
      catchError((err) => {
        console.error('Error saving historia:', err);
        this.notifications.error(err?.error?.error || 'No se pudo guardar la historia.');
        return of(null);
      })
    ).subscribe((saved) => {
      this.saving.set(false);
      if (!saved) { this.cdr.detectChanges(); return; }
      this.notifications.success(this.editingId() ? 'Historia actualizada.' : 'Historia creada.');
      this.resetForm();
      this.load();
    });
  }

  editar(h: Historia) {
    this.editingId.set(h.id);
    this.form = {
      titulo: h.titulo,
      mediaUrl: h.mediaUrl,
      mediaTipo: h.mediaTipo || 'image',
      posterUrl: h.posterUrl || '',
      link: h.link || '',
      linkLabel: h.linkLabel || '',
      bg: h.bg || 'linear-gradient(135deg,#1d63c1,#4aace7)',
      orden: h.orden ?? 0,
      activa: h.activa !== false,
    };
    this.selectedFileName.set('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  cancelarEdicion() { this.resetForm(); }

  resetForm() {
    this.editingId.set(null);
    this.form = this.emptyForm();
    this.selectedFileName.set('');
  }

  async toggleActiva(h: Historia) {
    this.historiasService.actualizarHistoria(h.id, { activa: !h.activa }).pipe(
      catchError(() => { this.notifications.error('No se pudo actualizar.'); return of(null); })
    ).subscribe((res) => { if (res) this.load(); });
  }

  async eliminar(h: Historia) {
    const ok = await this.notifications.confirm({
      titulo: 'Eliminar historia',
      mensaje: `¿Eliminar "${h.titulo}"? Esto también borrará el archivo asociado.`,
      tipo: 'danger',
      confirmarTexto: 'Eliminar',
    });
    if (!ok) return;
    this.historiasService.eliminarHistoria(h.id).pipe(
      catchError(() => { this.notifications.error('No se pudo eliminar.'); return of(null); })
    ).subscribe((res) => {
      if (res !== null) { this.notifications.success('Historia eliminada.'); this.load(); }
    });
  }
}
