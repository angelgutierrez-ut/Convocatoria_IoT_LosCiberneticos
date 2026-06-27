import {
  DecimalPipe,
  DatePipe,
  NgClass
} from '@angular/common';

import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild
} from '@angular/core';

import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import {
  Color,
  GaugeModule,
  LineChartModule,
  ScaleType
} from '@swimlane/ngx-charts';

import {
  catchError,
  EMPTY,
  forkJoin,
  Subscription,
  switchMap,
  tap,
  timer
} from 'rxjs';

import { Lectura } from '../core/lectura.model';

import {
  Promedios,
  TotalLecturas,
  TelemetriaService
} from '../core/telemetria';


//====================================================
// CONSTANTES DEL DOMINIO
//====================================================

export const API_ENDPOINT =
  'http://localhost:8080/api/telemetria';

// Temperatura (°C)
export const TEMP_MINIMA = 90;
export const TEMP_MAXIMA = 95;

// Humedad (%)
export const HUMEDAD_MINIMA = 50;
export const HUMEDAD_MAXIMA = 90;


//====================================================
// INTERFACES AUXILIARES
//====================================================

interface Indicadores {

  temperaturaActual: number | null;

  humedadActual: number | null;

  promedioTemperatura: number;

  promedioHumedad: number;

}

interface EstadoDashboard {

  tipo: 'normal' | 'warning' | 'alert' | 'sin-datos';

  titulo: string;

  descripcion: string;

}


//====================================================
// COMPONENTE
//====================================================

@Component({
  selector: 'app-dashboard',

  imports: [
    DecimalPipe,
    DatePipe,
    NgClass,
    LineChartModule,
    GaugeModule
  ],

  templateUrl: './dashboard.html',

  styleUrl: './dashboard.scss'
})

export class Dashboard {

  //--------------------------------------------------
  // Dependencias
  //--------------------------------------------------

  private readonly telemetria = inject(TelemetriaService);

  private readonly destroyRef = inject(DestroyRef);


  //--------------------------------------------------
  // Referencias HTML
  //--------------------------------------------------

  private readonly lineChartContainer =
    viewChild<ElementRef<HTMLElement>>('lineChartContainer');

  private readonly gaugeContainer =
    viewChild<ElementRef<HTMLElement>>('gaugeContainer');


  //--------------------------------------------------
  // Resize
  //--------------------------------------------------

  private resizeObserver?: ResizeObserver;

  readonly lineChartView =
    signal<[number, number]>([700, 320]);

  readonly gaugeChartView =
    signal<[number, number]>([350, 280]);


  //--------------------------------------------------
  // Información general
  //--------------------------------------------------

  readonly endpoint = API_ENDPOINT;

  readonly intervaloActualizacion = 5000;

  readonly maxDiasConsulta = 30;

  readonly backendConectado = signal(false);

  readonly temperaturaMinima = TEMP_MINIMA;
  readonly temperaturaMaxima = TEMP_MAXIMA;

  readonly humedadMinima = HUMEDAD_MINIMA;
  readonly humedadMaxima = HUMEDAD_MAXIMA;


  //--------------------------------------------------
  // Estado de la aplicación
  //--------------------------------------------------

  readonly cargando = signal(true);

  readonly errorMensaje =
    signal<string | null>(null);


  //--------------------------------------------------
  // Datos obtenidos del backend
  //--------------------------------------------------

  readonly lecturas =
    signal<Lectura[]>([]);

  readonly promedios =
    signal<Promedios>({
      promedioTemperatura: 0,
      promedioHumedad: 0
    });

    readonly totalLecturas = signal<TotalLecturas | null>(null);

  //--------------------------------------------------
  // FILTRO POR FECHAS
  //--------------------------------------------------

  readonly fechaInicio = signal<string>('');

  readonly fechaFin = signal<string>('');

  readonly modoHistorico = signal(false);

  //--------------------------------------------------
  // REGISTRO MANUAL
  //--------------------------------------------------

  readonly temperaturaManual = signal<string>('');

  readonly humedadManual = signal<string>('');

  readonly registrando = signal(false);

  readonly mensajeRegistro = signal<string | null>(null);

  readonly ultimaLecturaRegistrada = signal<Lectura | null>(null);


  //--------------------------------------------------
  // COMPUTED PRINCIPALES
  //--------------------------------------------------

  /**
   * Última lectura disponible.
   */
  readonly ultimaLectura = computed(() => {

    const datos = this.lecturas();

    if (datos.length === 0) {
      return null;
    }

    return [...datos].sort(

      (a, b) =>

        new Date(b.fecha).getTime()

        -

        new Date(a.fecha).getTime()

    )[0];

  });

  /**
   * Tiemmpo desde la última lectura disponible.
  */

  readonly tiempoDesdeUltimaLectura = computed(() => {

    const lectura = this.ultimaLectura();
  
    if (!lectura) {
  
      return 'Sin datos';
  
    }
  
    const ahora = new Date();
  
    const fecha = new Date(lectura.fecha);
  
    const segundos = Math.floor(
      (ahora.getTime() - fecha.getTime()) / 1000
    );
  
    if (segundos < 60) {
  
      return `Hace ${segundos} s`;
  
    }
  
    const minutos = Math.floor(segundos / 60);
  
    if (minutos < 60) {
  
      return `Hace ${minutos} min`;
  
    }
  
    const horas = Math.floor(minutos / 60);
  
    return `Hace ${horas} h`;
  
  });


  /**
   * Indicadores principales del Dashboard.
   */
  readonly indicadores = computed<Indicadores>(() => ({

    temperaturaActual:
      this.ultimaLectura()?.temperatura ?? null,

    humedadActual:
      this.ultimaLectura()?.humedad ?? null,

    promedioTemperatura:
      this.promedios().promedioTemperatura,

    promedioHumedad:
      this.promedios().promedioHumedad

  }));

  readonly cantidadLecturas = computed(() =>

    this.totalLecturas()?.totalLecturas ?? 0
  
  );


  /**
   * Acceso rápido.
   */
  readonly temperaturaActual =
    computed(() => this.indicadores().temperaturaActual);

  readonly humedadActual =
    computed(() => this.indicadores().humedadActual);


  /**
   * Historial ordenado cronológicamente.
   */
  readonly historialOrdenado = computed(() =>

    [...this.lecturas()].sort(

      (a, b) =>

        new Date(a.fecha).getTime()

        -

        new Date(b.fecha).getTime()

    )

  );


  //--------------------------------------------------
  // Constructor
  //--------------------------------------------------

  constructor() {

    this.iniciarTiempoReal();

    afterNextRender(() => {

      this.inicializarRangoFechas();

      this.updateChartViews();

      this.observeChartContainers();

    });

  }

  private iniciarTiempoReal(): void {

    this.pollingSubscription?.unsubscribe();
  
    this.pollingSubscription = timer(0, this.intervaloActualizacion)
  
      .pipe(
  
        switchMap(() =>
  
          forkJoin({
  
            lecturas:
  
              this.telemetria.getUltimasLecturas(),
  
            promedios:
  
              this.telemetria.getPromedios(),

              totalLecturas:
                this.telemetria.getTotalLecturas()
  
          }).pipe(
  
            tap(() => {
  
              this.cargando.set(false);
  
              this.errorMensaje.set(null);

              this.backendConectado.set(true);
  
            }),
  
            catchError((error: unknown) => {

              this.backendConectado.set(false);
  
              this.cargando.set(false);
  
              this.errorMensaje.set(
  
                this.buildErrorMessage(error)
  
              );
  
              return EMPTY;
  
            })
  
          )
  
        )
  
      )
  
      .subscribe((respuesta) => {
  
        this.lecturas.set(respuesta.lecturas);
  
        this.promedios.set(respuesta.promedios);

        this.totalLecturas.set(
          respuesta.totalLecturas
        );
  
        queueMicrotask(() =>
  
          this.updateChartViews()
  
        );
  
      });
  
  }

  consultarPorRango(): void {

    if (!this.fechaInicio() || !this.fechaFin()) {
  
      this.errorMensaje.set(
        'Debe seleccionar la fecha inicial y la fecha final.'
      );
  
      return;
  
    }

    if (!this.validarRangoFechas()) {

      return;
    
    }
  
    this.pollingSubscription?.unsubscribe();
  
    this.modoHistorico.set(true);
  
    this.cargando.set(true);
  
    this.errorMensaje.set(null);
  
    forkJoin({
  
      lecturas: this.telemetria.getLecturasPorRango(
        this.fechaInicio(),
        this.fechaFin()
      ),
  
      promedios: this.telemetria.getPromediosPorRango(
        this.fechaInicio(),
        this.fechaFin()
      )
  
    })
  
    .subscribe({
  
      next: (respuesta) => {
  
        this.lecturas.set(respuesta.lecturas);
  
        this.promedios.set(respuesta.promedios);
  
        this.cargando.set(false);
  
        queueMicrotask(() =>
          this.updateChartViews()
        );
  
      },
  
      error: (error) => {
  
        this.errorMensaje.set(
          this.buildErrorMessage(error)
        );
  
        this.cargando.set(false);
  
      }
  
    });
  
  }

  restablecerTiempoReal(): void {

    this.fechaInicio.set('');
  
    this.fechaFin.set('');
  
    this.modoHistorico.set(false);
  
    this.iniciarTiempoReal();
  
  }

  actualizarFechaInicio(valor: string): void {

    this.fechaInicio.set(valor);

    this.validarRangoFechasEnEdicion();
  
  }

  actualizarFechaFin(valor: string): void {

    this.fechaFin.set(valor);

    this.validarRangoFechasEnEdicion();
  
  }  

  //--------------------------------------------------
  // CLASIFICACIÓN DE TEMPERATURA
  //--------------------------------------------------

  readonly estadoTemperatura = computed(() => {

    const temperatura = this.temperaturaActual();

    if (temperatura === null) {
      return {
        tipo: 'sin-datos',
        texto: 'Sin datos'
      };
    }

    if (temperatura < TEMP_MINIMA) {
      return {
        tipo: 'warning',
        texto: 'Muy fría'
      };
    }

    if (temperatura <= TEMP_MAXIMA) {
      return {
        tipo: 'normal',
        texto: 'Óptima'
      };
    }

    return {
      tipo: 'alert',
      texto: 'Alta'
    };

  });


  //--------------------------------------------------
  // CLASIFICACIÓN DE HUMEDAD
  //--------------------------------------------------

  readonly estadoHumedad = computed(() => {

    const humedad = this.humedadActual();

    if (humedad === null) {
      return {
        tipo: 'sin-datos',
        texto: 'Sin datos'
      };
    }

    if (humedad < HUMEDAD_MINIMA) {
      return {
        tipo: 'warning',
        texto: 'Muy seca'
      };
    }

    if (humedad <= HUMEDAD_MAXIMA) {
      return {
        tipo: 'normal',
        texto: 'Óptima'
      };
    }

    return {
      tipo: 'alert',
      texto: 'Muy húmeda'
    };

  });


  //--------------------------------------------------
  // ESTADO GLOBAL DEL HORNO
  //--------------------------------------------------

  readonly estadoGlobal = computed<EstadoDashboard>(() => {

    const t = this.temperaturaActual();

    const h = this.humedadActual();

    if (t === null || h === null) {

      return {

        tipo: 'sin-datos',

        titulo: 'Sin datos',

        descripcion:
          'No existen lecturas disponibles del horno.'

      };

    }

    if (t > TEMP_MAXIMA || h > HUMEDAD_MAXIMA) {

      return {

        tipo: 'alert',

        titulo: 'Alerta',

        descripcion:
          'Existe riesgo de sobrecalentamiento o exceso de humedad.'

      };

    }

    if (t < TEMP_MINIMA || h < HUMEDAD_MINIMA) {

      return {

        tipo: 'warning',

        titulo: 'Advertencia',

        descripcion:
          'Las condiciones aún no son óptimas para una cocción uniforme.'

      };

    }

    return {

      tipo: 'normal',

      titulo: 'Operación normal',

      descripcion:
        'La temperatura y la humedad están dentro del rango recomendado.'

    };

  });


  //--------------------------------------------------
  // MENSAJE PRINCIPAL DEL DASHBOARD
  //--------------------------------------------------

  readonly mensajePrincipal = computed(() => {

    switch (this.estadoGlobal().tipo) {

      case 'alert':

        return '⚠ Riesgo de tortillas quemadas. Revise inmediatamente el horno.';

      case 'warning':

        return '⚠ El horno aún no alcanza las condiciones ideales de cocción.';

      case 'normal':

        return '✓ El proceso de cocción se desarrolla dentro de los parámetros establecidos.';

      default:

        return 'Esperando información del dispositivo IoT.';

    }

  });

  //--------------------------------------------------
  // SIN REGISTROS QUE MOSTRAR
  //--------------------------------------------------

  readonly sinDatosHistoricos = computed(() => {

    return this.modoHistorico()
        && !this.cargando()
        && this.lecturas().length === 0;
  
  });


  //--------------------------------------------------
  // KPI
  //--------------------------------------------------

  // readonly totalLecturas = computed(() =>
  //   this.lecturas().length
  // );

  readonly ultimaActualizacion = computed(() =>
    this.ultimaLectura()?.fecha ?? null
  );


  //--------------------------------------------------
  // DATOS PARA EL GAUGE
  //--------------------------------------------------

  readonly gaugeResults = computed(() => {

    const temperatura = this.temperaturaActual();

    if (temperatura === null) {
      return [];
    }

    return [

      {

        name: 'Temperatura',

        value: temperatura

      }

    ];

  });


  //--------------------------------------------------
  // ESQUEMA DE COLORES DEL GAUGE
  //--------------------------------------------------

  readonly gaugeScheme = computed<Color>(() => {

    const estado = this.estadoGlobal().tipo;

    let domain: string[];

    switch (estado) {

      case 'alert':

        domain = ['#dc3545'];
        break;

      case 'warning':

        domain = ['#ffc107'];
        break;

      case 'normal':

        domain = ['#28a745'];
        break;

      default:

        domain = ['#94a3b8'];

    }

    return {

      name: 'estado',

      selectable: false,

      group: ScaleType.Ordinal,

      domain

    };

  });

//--------------------------------------------------
// ESQUEMA DE COLORES DE LA GRÁFICA
//--------------------------------------------------

readonly lineChartScheme: Color = {

  name: 'telemetria',

  selectable: false,

  group: ScaleType.Ordinal,

  domain: [

    '#ef4444', // Temperatura

    '#3b82f6'  // Humedad

  ]

};

  //--------------------------------------------------
  // GRÁFICA HISTÓRICA
  //--------------------------------------------------

  readonly chartData = computed(() => {

    const historial = this.historialOrdenado();

    return [

      {

        name: 'Temperatura',

        series:

          historial.map(lectura => ({

            name: new Date(lectura.fecha).toLocaleTimeString('es-CO', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit'
            }),

            value: lectura.temperatura

          }))

      },

      {

        name: 'Humedad',

        series:

          historial.map(lectura => ({

            // name: new Date(lectura.fecha),
            name: new Date(lectura.fecha).toLocaleTimeString('es-CO', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit'
            }),

            value: lectura.humedad

          }))

      }

    ];

  });


  //--------------------------------------------------
  // CLASE CSS PRINCIPAL
  //--------------------------------------------------

  readonly estadoClase = computed(() =>
    this.estadoGlobal().tipo
  );


  //--------------------------------------------------
  // CONFIGURACIÓN DE GRÁFICAS
  //--------------------------------------------------

  readonly showXAxis = true;

  readonly showYAxis = true;

  readonly gradient = false;

  readonly showLegend = true;

  readonly showXAxisLabel = false;

  readonly showYAxisLabel = true;

  readonly xAxisLabel = 'Hora';

  readonly yAxisLabel = 'Valor';

  readonly gaugeMin = 0;

  readonly gaugeMax = 120;

  // Sobre el Polling y Tiempo Real
  private pollingSubscription?: Subscription;

  //--------------------------------------------------
  // OBSERVADOR DE TAMAÑO
  //--------------------------------------------------

  /**
   * Observa el tamaño de los contenedores de las gráficas
   * para redibujarlas automáticamente cuando cambia el
   * tamaño de la ventana.
   */
  private observeChartContainers(): void {

    this.resizeObserver = new ResizeObserver(() => {

      this.updateChartViews();

    });

    const lineContainer = this.lineChartContainer()?.nativeElement;

    if (lineContainer) {
      this.resizeObserver.observe(lineContainer);
    }

    const gaugeContainer = this.gaugeContainer()?.nativeElement;

    if (gaugeContainer) {
      this.resizeObserver.observe(gaugeContainer);
    }

    this.destroyRef.onDestroy(() => {

      this.resizeObserver?.disconnect();

    });

  }


  //--------------------------------------------------
  // ACTUALIZACIÓN DEL TAMAÑO DE LAS GRÁFICAS
  //--------------------------------------------------

  /**
   * Ajusta dinámicamente el tamaño de los componentes
   * ngx-charts según el ancho disponible.
   */
  private updateChartViews(): void {

    const lineContainer = this.lineChartContainer()?.nativeElement;

    if (lineContainer) {

      const width = Math.max(lineContainer.clientWidth, 400);

      this.lineChartView.set([

        width,

        320

      ]);

    }

    const gaugeContainer = this.gaugeContainer()?.nativeElement;

    if (gaugeContainer) {

      const width = Math.max(gaugeContainer.clientWidth, 260);

      this.gaugeChartView.set([

        width,

        280

      ]);

    }

  }


  //--------------------------------------------------
  // MENSAJES DE ERROR
  //--------------------------------------------------

  /**
   * Convierte cualquier error HTTP en un mensaje
   * amigable para el usuario.
   */
  private buildErrorMessage(error: unknown): string {

    if (!navigator.onLine) {

      return 'No hay conexión a Internet.';

    }

    if (typeof error === 'object' && error !== null && 'status' in error) {

      const status = Number(error.status);

      switch (status) {

        case 0:

          return 'No fue posible conectarse con el backend. Verifique que Spring Boot esté ejecutándose en http://localhost:8080 y que CORS esté habilitado.';

        case 404:

          return 'El endpoint solicitado no existe.';

        case 500:

          return 'El servidor presentó un error interno.';

        default:

          return `Error HTTP ${status}.`;

      }

    }

    return 'Se produjo un error inesperado al consultar la telemetría.';

  }

  //--------------------------------------------------
  // INSERTAR REGISTRO MANUAL
  //--------------------------------------------------

  registrarLecturaManual(): void {

    const temperatura = Number(this.temperaturaManual());
  
    const humedad = Number(this.humedadManual());
  
    if (isNaN(temperatura) || isNaN(humedad)) {
  
      this.errorMensaje.set(
        'Debe ingresar una temperatura y humedad válidas.'
      );
  
      return;
  
    }
  
    this.registrando.set(true);
  
    this.mensajeRegistro.set(null);
  
    this.errorMensaje.set(null);
  
    this.telemetria.registrarLecturaManual({
  
      temperatura,
  
      humedad
  
    }).subscribe({
  
      next: (lectura) => {

        this.registrando.set(false);
      
        this.mensajeRegistro.set(
          'Lectura registrada correctamente.'
        );
      
        this.ultimaLecturaRegistrada.set(
          lectura
        );
      
        this.limpiarFormulario();
      
        if (this.modoHistorico()) {
      
          this.consultarPorRango();
      
        } else {
      
          this.recargarDashboard();
      
        }
      
        setTimeout(() => {
      
          this.mensajeRegistro.set(null);
      
          this.ultimaLecturaRegistrada.set(null);
      
        }, 4000);
      
      },
  
      error: (error) => {
  
        this.registrando.set(false);
  
        this.errorMensaje.set(
          this.buildErrorMessage(error)
        );
  
      }
  
    });
  
  }

  private limpiarFormulario(): void {

    this.temperaturaManual.set('');
  
    this.humedadManual.set('');
  
  }

  private recargarDashboard(): void {

    forkJoin({
  
      lecturas: this.telemetria.getUltimasLecturas(),
  
      promedios: this.telemetria.getPromedios()
  
    }).subscribe({
  
      next: (respuesta) => {
  
        this.lecturas.set(respuesta.lecturas);
  
        this.promedios.set(respuesta.promedios);
  
        queueMicrotask(() =>
  
          this.updateChartViews()
  
        );
  
      },
  
      error: (error) => {
  
        this.errorMensaje.set(
  
          this.buildErrorMessage(error)
  
        );
  
      }
  
    });
  
  }


  //--------------------------------------------------
  // MÉTODOS AUXILIARES
  //--------------------------------------------------

  /**
 * Determina el estado de una lectura.
 */
protected obtenerEstadoLectura(
  lectura: Lectura
): 'normal' | 'warning' | 'alert' {

  if (
    lectura.temperatura > TEMP_MAXIMA ||
    lectura.humedad > HUMEDAD_MAXIMA
  ) {

    return 'alert';

  }

  if (
    lectura.temperatura < TEMP_MINIMA ||
    lectura.humedad < HUMEDAD_MINIMA
  ) {

    return 'warning';

  }

  return 'normal';

}

/**
 * Texto asociado al estado de una lectura.
 */
protected obtenerTextoEstado(
  lectura: Lectura
): string {

  switch (this.obtenerEstadoLectura(lectura)) {

    case 'alert':
      return 'Alerta';

    case 'warning':
      return 'Advertencia';

    default:
      return 'Normal';

  }

}

  /**
   * Formatea una fecha ISO para mostrarla
   * en el Dashboard.
   */
  protected formatearFecha(fecha: string | null): string {

    if (!fecha) {

      return '--';

    }

    return new Intl.DateTimeFormat(

      'es-CO',

      {

        dateStyle: 'short',

        timeStyle: 'medium'

      }

    ).format(new Date(fecha));

  }


  /**
   * Devuelve true cuando existen lecturas.
   */
  protected tieneLecturas(): boolean {

    return this.lecturas().length > 0;

  }


  /**
   * Devuelve el porcentaje aproximado de ocupación
   * del rango óptimo de temperatura.
   *
   * Será útil para futuras tarjetas KPI.
   */
  protected porcentajeTemperatura(): number {

    const temperatura = this.temperaturaActual();

    if (temperatura === null) {

      return 0;

    }

    return Math.round((temperatura / this.gaugeMax) * 100);

  }

  private inicializarRangoFechas(): void {

    const ahora = new Date();
  
    const haceUnaHora = new Date(
      ahora.getTime() - 60 * 60 * 1000
    );
  
    this.fechaInicio.set(
      this.formatearDatetimeLocal(haceUnaHora)
    );
  
    this.fechaFin.set(
      this.formatearDatetimeLocal(ahora)
    );
  
  }

  private formatearDatetimeLocal(fecha: Date): string {

    const year = fecha.getFullYear();
  
    const month = String(
      fecha.getMonth() + 1
    ).padStart(2, '0');
  
    const day = String(
      fecha.getDate()
    ).padStart(2, '0');
  
    const hour = String(
      fecha.getHours()
    ).padStart(2, '0');
  
    const minute = String(
      fecha.getMinutes()
    ).padStart(2, '0');
  
    return `${year}-${month}-${day}T${hour}:${minute}`;
  
  }

  private validarRangoFechas(): boolean {

    const inicio = new Date(this.fechaInicio());
  
    const fin = new Date(this.fechaFin());
  
    // La fecha inicial no puede ser posterior
    if (inicio > fin) {
  
      this.errorMensaje.set(
        'La fecha inicial no puede ser posterior a la fecha final.'
      );
  
      return false;
  
    }
  
    // Diferencia en días
    const diferenciaDias =
      (fin.getTime() - inicio.getTime()) /
      (1000 * 60 * 60 * 24);
  
    if (diferenciaDias > this.maxDiasConsulta) {
  
      this.errorMensaje.set(
        `El rango máximo permitido es de ${this.maxDiasConsulta} días.`
      );
  
      return false;
  
    }
  
    return true;
  
  }

  private validarRangoFechasEnEdicion(): void {

    // Si todavía falta una fecha, no validamos
    if (!this.fechaInicio() || !this.fechaFin()) {
  
      this.errorMensaje.set(null);
  
      return;
  
    }
  
    const inicio = new Date(this.fechaInicio());
  
    const fin = new Date(this.fechaFin());
  
    // Fecha inicial posterior
    if (inicio > fin) {
  
      this.errorMensaje.set(
        'La fecha inicial no puede ser posterior a la fecha final.'
      );
  
      return;
  
    }
  
    const diferenciaDias =
      (fin.getTime() - inicio.getTime()) /
      (1000 * 60 * 60 * 24);
  
    if (diferenciaDias > this.maxDiasConsulta) {
  
      this.errorMensaje.set(
        `El rango máximo permitido es de ${this.maxDiasConsulta} días.`
      );
  
      return;
  
    }
  
    // Todo correcto
    this.errorMensaje.set(null);
  
  }


}

