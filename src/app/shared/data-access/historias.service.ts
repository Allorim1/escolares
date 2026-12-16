import { Injectable, signal, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface Historia {
  id: string;
  titulo: string;
  mediaUrl: string;
  mediaTipo: 'image' | 'video';
  posterUrl?: string;
  link?: string;
  linkLabel?: string;
  bg?: string;
  orden: number;
  activa: boolean;
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

export interface HistoriaUploadResponse {
  url: string;
  mediaTipo: 'image' | 'video';
  filename: string;
  originalname: string;
  mimetype: string;
  size: number;
}

@Injectable({ providedIn: 'root' })
export class HistoriasService {
  private http = inject(HttpClient);
  private apiUrl = environment.apiUrl;

  historias = signal<Historia[]>([]);

  getHistorias(): Observable<Historia[]> {
    return this.http.get<Historia[]>(`${this.apiUrl}/historias`).pipe(
      tap((list) => this.historias.set(Array.isArray(list) ? list : []))
    );
  }

  getHistoriasAdmin(): Observable<Historia[]> {
    return this.http.get<Historia[]>(`${this.apiUrl}/historias/admin`);
  }

  uploadMedia(file: File): Observable<HistoriaUploadResponse> {
    const fd = new FormData();
    fd.append('file', file);
    return this.http.post<HistoriaUploadResponse>(`${this.apiUrl}/historias/upload`, fd);
  }

  crearHistoria(data: Omit<Historia, 'id' | 'createdAt' | 'updatedAt'>): Observable<Historia> {
    return this.http.post<Historia>(`${this.apiUrl}/historias`, data);
  }

  actualizarHistoria(id: string, data: Partial<Historia>): Observable<Historia> {
    return this.http.put<Historia>(`${this.apiUrl}/historias/${id}`, data);
  }

  eliminarHistoria(id: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/historias/${id}`);
  }
}
