/**
 * ============================================================
 * MÓDULO DE PAGOS — Frontend (Flow Chile)
 * ============================================================
 *
 * Este módulo se encarga de:
 *   1. Recopilar los datos del carrito y formulario de checkout
 *   2. Enviar los datos al backend (POST /api/payments/create)
 *   3. Redirigir al usuario a la página de pago de Flow
 *   4. Manejar el retorno del usuario y mostrar feedback
 *
 * FLUJO:
 *   Usuario confirma pedido → llamar a iniciarPago()
 *   → Backend crea orden en Supabase + Flow
 *   → Backend retorna { paymentUrl }
 *   → Redirigir usuario a paymentUrl (Flow)
 *   → Usuario paga en Flow
 *   → Flow redirige al usuario de vuelta a nuestra web
 *   → Mostramos mensaje de éxito/error según query params
 *
 * SEGURIDAD:
 *   - NUNCA manejamos datos de tarjeta en nuestro frontend
 *   - El pago se procesa 100% en la plataforma de Flow
 *   - Solo enviamos email, total e items al backend
 */

const FlowPayment = (function () {
  // ── Configuración ────────────────────────────────────────
  // Cambiar en producción a la URL real de tu backend
  const BACKEND_URL = 'http://localhost:3000';

  /**
   * iniciarPago — Envía los datos del pedido al backend y redirige a Flow.
   *
   * Esta es la función principal que conecta el checkout del frontend
   * con la pasarela de pago Flow a través de nuestro backend.
   *
   * @param {Object} datosPedido - Datos del pedido
   * @param {string} datosPedido.email - Email del cliente
   * @param {string} datosPedido.nombre - Nombre del cliente
   * @param {number} datosPedido.total - Total a pagar en CLP
   * @param {Array}  datosPedido.items - Items del carrito
   * @param {string} datosPedido.tipoEntrega - 'pickup' o 'delivery'
   * @param {string} [datosPedido.direccion] - Dirección de despacho
   * @param {string} [datosPedido.comentario] - Comentarios
   * @returns {Promise<void>}
   *
   * @example
   *   await FlowPayment.iniciarPago({
   *     email: 'cliente@email.com',
   *     nombre: 'Juan Pérez',
   *     total: 15000,
   *     items: Cart.getItems().map(i => ({
   *       productId: i.product.id,
   *       nombre: i.product.name,
   *       cantidad: i.quantity,
   *       precio: i.product.price
   *     })),
   *     tipoEntrega: 'delivery',
   *     direccion: 'Calle 123, Santiago'
   *   });
   */
  async function iniciarPago(datosPedido) {
    try {
      // ── Validación del lado del cliente ──────────────────
      if (!datosPedido.email || !datosPedido.total || !datosPedido.items) {
        throw new Error('Datos incompletos: email, total e items son obligatorios.');
      }

      if (datosPedido.total <= 0) {
        throw new Error('El total debe ser mayor a $0.');
      }

      // ── Mostrar estado de carga ──────────────────────────
      mostrarCargando(true);

      // ── Llamar al backend ────────────────────────────────
      const response = await fetch(`${BACKEND_URL}/api/payments/create`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(datosPedido)
      });

      const resultado = await response.json();

      if (!response.ok || !resultado.success) {
        throw new Error(resultado.error || 'Error al procesar el pago.');
      }

      // ── Guardar el ID del pedido localmente ──────────────
      // (para mostrar en la página de retorno)
      try {
        sessionStorage.setItem('ultimo_pedido_id', resultado.orderId);
      } catch (_e) { /* sessionStorage puede no estar disponible */ }

      // ── Redirigir al usuario a Flow ──────────────────────
      // Flow se encarga del cobro en su plataforma segura.
      // El usuario ingresa sus datos de tarjeta/banco allá.
      console.log('🔄 Redirigiendo a Flow para completar el pago...');
      window.location.href = resultado.paymentUrl;

    } catch (error) {
      console.error('❌ Error al iniciar pago:', error.message);
      mostrarCargando(false);
      mostrarError(error.message);
    }
  }

  /**
   * verificarRetornoPago — Revisa los query params al cargar la página
   * para detectar si el usuario vuelve de Flow después de pagar.
   *
   * Flow redirige al usuario a nuestra urlReturn con query params:
   *   ?payment=success&order=123  → Pago exitoso
   *   ?payment=rejected&order=123 → Pago rechazado
   *   ?payment=pending&order=123  → Pago pendiente
   *   ?payment=error              → Error general
   *
   * Llama a esta función en el DOMContentLoaded de tu app.
   */
  function verificarRetornoPago() {
    const params = new URLSearchParams(window.location.search);
    const paymentStatus = params.get('payment');
    const orderId = params.get('order');

    if (!paymentStatus) return; // No viene de Flow

    // Limpiar los query params de la URL (para que no se reprocese)
    window.history.replaceState({}, '', window.location.pathname);

    switch (paymentStatus) {
      case 'success':
        mostrarMensajePago({
          tipo: 'exito',
          titulo: '¡Pago Exitoso! 🎉',
          mensaje: `Tu pedido #${orderId} ha sido confirmado. ¡Estamos preparando tu comida!`,
          icono: '✅'
        });
        // Vaciar el carrito después de un pago exitoso
        if (window.Cart) {
          window.Cart.clear();
        }
        break;

      case 'rejected':
        mostrarMensajePago({
          tipo: 'error',
          titulo: 'Pago Rechazado 😔',
          mensaje: `El pago para el pedido #${orderId} fue rechazado. Puedes intentarlo nuevamente.`,
          icono: '❌'
        });
        break;

      case 'pending':
        mostrarMensajePago({
          tipo: 'info',
          titulo: 'Pago Pendiente ⏳',
          mensaje: `El pago para el pedido #${orderId} está siendo procesado. Te notificaremos por email.`,
          icono: '⏳'
        });
        break;

      case 'error':
      default:
        mostrarMensajePago({
          tipo: 'error',
          titulo: 'Error en el Pago 😞',
          mensaje: 'Hubo un problema al procesar tu pago. Por favor, intenta nuevamente.',
          icono: '⚠️'
        });
        break;
    }
  }


  // ── Funciones auxiliares de UI ────────────────────────────

  /**
   * mostrarCargando — Muestra/oculta un overlay de carga sobre el botón.
   * @param {boolean} activo
   */
  function mostrarCargando(activo) {
    const btnSubmit = document.getElementById('btn-submit-order');
    if (!btnSubmit) return;

    if (activo) {
      btnSubmit.disabled = true;
      btnSubmit.dataset.originalText = btnSubmit.textContent;
      // Crear contenido de carga con texto seguro
      while (btnSubmit.firstChild) btnSubmit.removeChild(btnSubmit.firstChild);
      const spinner = document.createElement('span');
      spinner.className = 'payment-spinner';
      spinner.textContent = '⏳';
      const text = document.createTextNode(' Procesando pago...');
      btnSubmit.appendChild(spinner);
      btnSubmit.appendChild(text);
      btnSubmit.classList.add('btn--loading');
    } else {
      btnSubmit.disabled = false;
      while (btnSubmit.firstChild) btnSubmit.removeChild(btnSubmit.firstChild);
      const icon = document.createElement('span');
      icon.textContent = '✅ Confirmar y Pagar';
      btnSubmit.appendChild(icon);
      btnSubmit.classList.remove('btn--loading');
    }
  }

  /**
   * mostrarError — Muestra un mensaje de error al usuario.
   * @param {string} mensaje
   */
  function mostrarError(mensaje) {
    // Intentar usar un contenedor existente de errores
    let errorContainer = document.getElementById('payment-error');

    if (!errorContainer) {
      errorContainer = document.createElement('div');
      errorContainer.id = 'payment-error';
      errorContainer.className = 'payment-error-msg';

      const form = document.getElementById('order-form');
      if (form) {
        form.parentNode.insertBefore(errorContainer, form);
      }
    }

    // Crear contenido de error seguramente (sin innerHTML)
    while (errorContainer.firstChild) errorContainer.removeChild(errorContainer.firstChild);
    const text = document.createTextNode(mensaje);
    errorContainer.appendChild(text);
    errorContainer.style.display = 'block';

    // Auto-ocultar después de 8 segundos
    setTimeout(() => {
      errorContainer.style.display = 'none';
    }, 8000);
  }

  /**
   * mostrarMensajePago — Muestra un modal con el resultado del pago.
   * @param {Object} config
   * @param {string} config.tipo - 'exito' | 'error' | 'info'
   * @param {string} config.titulo
   * @param {string} config.mensaje
   * @param {string} config.icono
   */
  function mostrarMensajePago({ tipo, titulo, mensaje, icono }) {
    // Crear overlay
    const overlay = document.createElement('div');
    overlay.className = 'payment-result-overlay';
    overlay.id = 'payment-result-overlay';

    // Crear modal
    const modal = document.createElement('div');
    modal.className = `payment-result-modal payment-result--${tipo}`;

    const iconEl = document.createElement('div');
    iconEl.className = 'payment-result__icon';
    iconEl.textContent = icono;

    const titleEl = document.createElement('h2');
    titleEl.className = 'payment-result__title';
    titleEl.textContent = titulo;

    const msgEl = document.createElement('p');
    msgEl.className = 'payment-result__message';
    msgEl.textContent = mensaje;

    const btn = document.createElement('button');
    btn.className = 'payment-result__btn';
    btn.textContent = tipo === 'exito' ? 'Volver al Menú' : 'Entendido';
    btn.addEventListener('click', () => {
      overlay.remove();
    });

    modal.appendChild(iconEl);
    modal.appendChild(titleEl);
    modal.appendChild(msgEl);
    modal.appendChild(btn);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    // Animar entrada
    requestAnimationFrame(() => {
      overlay.classList.add('payment-result-overlay--active');
    });
  }


  // ── API Pública ──────────────────────────────────────────
  return {
    iniciarPago,
    verificarRetornoPago
  };

})();

// Exportar al scope global
window.FlowPayment = FlowPayment;
