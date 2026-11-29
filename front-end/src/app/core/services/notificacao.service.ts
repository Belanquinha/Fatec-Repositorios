import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { NotificacaoItem, NotificacoesResumo } from '../models/notificacao.model';

@Injectable({
  providedIn: 'root',
})
export class NotificacaoService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiUrl}/notificacoes`;

  listar(): Observable<NotificacoesResumo> {
    return this.http.get<NotificacoesResumo>(this.apiUrl);
  }

  marcarComoLida(id: string): Observable<NotificacaoItem> {
    return this.http.patch<NotificacaoItem>(`${this.apiUrl}/${id}/lida`, {});
  }

  marcarTodasComoLidas(): Observable<{ atualizadas: number }> {
    return this.http.patch<{ atualizadas: number }>(`${this.apiUrl}/ler-todas`, {});
  }
}
