/**
 * Representa una lectura de telemetría proveniente del backend.
 * Cada lectura corresponde a una medición realizada por el ESP32
 * y almacenada en MongoDB.
 */
export interface Lectura {

  /**
   * Identificador generado por MongoDB.
   */
  id?: string;

  /**
   * Temperatura del horno en grados Celsius.
   */
  temperatura: number;

  /**
   * Humedad relativa en porcentaje.
   */
  humedad: number;

  /**
   * Unidad de la temperatura.
   * Normalmente "°C".
   */
  unidadTemperatura?: string;

  /**
   * Unidad de la humedad.
   * Normalmente "%".
   */
  unidadHumedad?: string;

  /**
   * Fecha y hora de la lectura (ISO-8601).
   */
  fecha: string;

}