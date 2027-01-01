
# Tareas

## Bonos-regalo
- [x] Base de datos de bonos y reglas compartidas (20 €/persona, 6 meses, mínimos 6 Laser Tag / 2 VR) con pruebas.
- [x] Funciones: solicitar bono, confirmar pago y enviar correo al comprador, ver bono, validar código.
- [x] Página pública /bonos-regalo con vista previa y enlace visible en el menú y el pie.
- [x] Bono imprimible A5 (/bono/:token) con QR, código y condiciones.
- [x] Pestaña «Bonos» en administración (confirmar pago, reenviar, canjear, anular).
- [x] Formulario de reserva: aplicar código del bono; sin anticipo si el bono vale 50 € o más (queda pendiente de confirmación).
- [x] Marcar el bono como canjeado al confirmar la reserva.

Nota: la pestaña «Bonos» de administración (confirmar pago, reenviar, canjear, anular) no se pudo probar con sesión de administrador; tampoco se ha enviado ningún correo real de bono.

## Pagos con SumUp (automático, Bizum como alternativa)
- [x] Registro de pagos y conexión con SumUp (crear cobro, comprobar estado, aviso automático).
- [x] Bonos: elegir tarjeta (SumUp) o Bizum; con SumUp el bono se activa y se envía al comprador.
- [x] Reservas: elegir tarjeta o Bizum para el anticipo de 50 €; con SumUp pasa a «Pago recibido» para revisión.
- [x] Página de vuelta del pago (confirmado, comprobando, no completado) con reintento o Bizum.
- [x] Administración: mostrar el pago con SumUp en bonos y reservas (sin probar con sesión de administrador).
- [x] Prueba de extremo a extremo con la cuenta de pruebas de SumUp (bono de 40 €, anticipo de 50 € y pago rechazado).
- [ ] Cobros reales: la clave conectada es de una cuenta de pruebas de SumUp. Espera a que el propietario sustituya la clave por la de su cuenta real con pagos online activados.
