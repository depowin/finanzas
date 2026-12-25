/** at: nombre del campo del formulario donde está el problema. clash: registro que ya existía con ese nombre. status: lo que respondió Google. */
export class AppError extends Error { constructor(message, options) { super(message, options); this.name = this.constructor.name; this.at = options?.at ?? null; this.clash = options?.clash ?? null; this.status = options?.status ?? null; } }
/** La sesión de Google no existe o ha caducado: hay que volver a tocar «Continuar». */
export class SessionError extends AppError {}
/** Google no da acceso al documento a esta cuenta, o el documento ya no existe. */
export class AccessError extends AppError {}
/** Otra persona cambió el mismo registro. */
export class ConflictError extends AppError {}
/** Un dato no cumple el modelo. */
export class InvalidDataError extends AppError {}
/** No hay red o Google no responde. */
export class NetworkError extends AppError {}
