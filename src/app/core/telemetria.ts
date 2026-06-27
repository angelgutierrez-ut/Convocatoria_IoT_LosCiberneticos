import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { Lectura } from './lectura.model';

/**
 * Respuesta del endpoint:
 * GET /api/telemetria/promedio
 */
export interface Promedios {
  promedioTemperatura: number;
  promedioHumedad: number;
}

export interface RegistroManualRequest {

  temperatura: number;

  humedad: number;

}

export interface TotalLecturas {

  totalLecturas: number;

}

@Injectable({
  providedIn: 'root'
})
export class TelemetriaService {

  private readonly http = inject(HttpClient);

  /**
   * URL base del backend.
   */
  private readonly apiUrl = 'http://localhost:8080/api/telemetria';

  /**
   * Obtiene las últimas 10 lecturas.
   * Utilizado por el Dashboard principal.
   */
  getUltimasLecturas(): Observable<Lectura[]> {
    return this.http.get<Lectura[]>(`${this.apiUrl}/ultimas`);
  }

  /**
   * Obtiene el historial completo de lecturas.
   */
  getTodasLasLecturas(): Observable<Lectura[]> {
    return this.http.get<Lectura[]>(this.apiUrl);
  }

  /**
   * Obtiene los promedios de temperatura y humedad.
   */
  getPromedios(): Observable<Promedios> {
    return this.http.get<Promedios>(`${this.apiUrl}/promedio`);
  }

/**
 * Obtiene los promedios de temperatura y humedad
 * para un rango específico de fechas.
 */
getPromediosPorRango(
  inicio: string,
  fin: string
): Observable<Promedios> {

  return this.http.get<Promedios>(
    `${this.apiUrl}/promedio/rango`,
    {
      params: {
        inicio,
        fin
      }
    }
  );

}

  /**
   * Consulta las lecturas comprendidas entre dos fechas.
   *
   * Las fechas deben enviarse en formato ISO-8601.
   */
  getLecturasPorRango(
    inicio: string,
    fin: string
  ): Observable<Lectura[]> {

    return this.http.get<Lectura[]>(
      `${this.apiUrl}/rango`,
      {
        params: {
          inicio,
          fin
        }
      }
    );
  }

  registrarLecturaManual(
    request: RegistroManualRequest
  ): Observable<Lectura> {
  
    return this.http.post<Lectura>(
      `${this.apiUrl}/manual`,
      request
    );
  
  }

  getTotalLecturas(): Observable<TotalLecturas> {

    return this.http.get<TotalLecturas>(
      `${this.apiUrl}/total`
    );
  
  }

  /**
   * Elimina todo el historial de telemetría.
   */
  eliminarHistorial(): Observable<{ mensaje: string }> {
    return this.http.delete<{ mensaje: string }>(this.apiUrl);
  }

}