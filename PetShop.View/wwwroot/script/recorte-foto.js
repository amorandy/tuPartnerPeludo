/*
 * Ventana "Cambiar foto" (al estilo de Outlook), sin librerías externas.
 *
 *   abrirCambioFoto({
 *       fotoActual: 'https://...',          // se muestra al abrir
 *       puedeEliminar: true,                // muestra "Eliminar foto"
 *       onGuardar: async (blob) => true,    // nueva foto recortada (JPEG 512x512)
 *       onEliminar: async () => true        // el usuario eliminó la foto
 *   });
 *
 * El usuario elige una imagen (botón, o arrastrándola a la ventana), la mueve
 * dentro del círculo, la acerca (modo Zoom) o la gira (modo Rotar) con la
 * barra, el mouse, el dedo o el teclado (flechas, + y -). "Guardar" se activa
 * solo cuando hay un cambio. Se sube el recorte, por eso el archivo original
 * puede pesar más de 2 MB.
 */
(function () {
    const TAMANO_SALIDA = 512;
    const CALIDAD_JPEG = 0.9;
    const ZOOM_MAXIMO = 4;
    const MB_MAXIMO_ORIGINAL = 20;
    const FOTO_DEFECTO = 'images/default-user.png';

    let modal, el, estado, opciones, pendiente, modo = 'zoom', guardando = false;

    // ------------------------------------------------------------------ UI
    function crearModal() {
        if (modal) return;

        const css = document.createElement('style');
        css.textContent = `
            #modalCambioFoto .modal-content { border-radius: 14px; }
            #modalCambioFoto .cf-area { position: relative; margin: 0 auto; background: #e5e7eb;
                touch-action: none; user-select: none; outline: none; overflow: hidden; }
            #modalCambioFoto .cf-area.editable { cursor: grab; }
            #modalCambioFoto .cf-area.arrastrando { cursor: grabbing; }
            #modalCambioFoto .cf-area:focus-visible { box-shadow: 0 0 0 3px rgba(158,129,35,.5); }
            #modalCambioFoto .cf-area.soltar-aqui { box-shadow: inset 0 0 0 3px #9e8123; }
            #modalCambioFoto canvas.cf-lienzo { display: block; width: 100%; height: 100%; }
            #modalCambioFoto .cf-estatica { position: absolute; inset: 0; display: flex;
                align-items: center; justify-content: center; }
            #modalCambioFoto .cf-estatica img { border-radius: 50%; object-fit: cover; background: #fff;
                box-shadow: 0 0 0 2px #fff, 0 2px 10px rgba(0,0,0,.15); }
            #modalCambioFoto .cf-controles { max-width: 320px; margin: 14px auto 0; }
            #modalCambioFoto .cf-controles .btn-icono { border: none; background: none; color: #374151;
                width: 34px; height: 34px; border-radius: 50%; }
            #modalCambioFoto .cf-controles .btn-icono:hover:not(:disabled) { background: #f3f4f6; }
            #modalCambioFoto input[type=range] { accent-color: #9e8123; }
            #modalCambioFoto .cf-modos { display: flex; justify-content: center; gap: 22px; margin-top: 2px; }
            #modalCambioFoto .cf-modo { border: none; background: none; font-size: .78rem; color: #6b7280;
                padding: 2px 4px 4px; border-bottom: 2px solid transparent; display: flex;
                flex-direction: column; align-items: center; gap: 2px; }
            #modalCambioFoto .cf-modo.activo { color: #111827; border-bottom-color: #9e8123; }
            #modalCambioFoto .cf-modo:disabled { opacity: .45; }
            #modalCambioFoto .cf-enlace { border: none; background: none; padding: 4px 0;
                color: #8a6d12; display: flex; align-items: center; gap: 8px; }
            #modalCambioFoto .cf-enlace:hover { text-decoration: underline; }
            #modalCambioFoto .cf-enlace.peligro { color: #b42318; }
            #modalCambioFoto .btn-gold { background-color: #9e8123; color: #fff; border: none; }
            #modalCambioFoto .btn-gold:hover:not(:disabled) { background-color: #82691b; color: #fff; }
            #modalCambioFoto .btn-gold:disabled { background-color: #d1d5db; color: #6b7280; }
        `;
        document.head.appendChild(css);

        const div = document.createElement('div');
        div.innerHTML = `
        <div class="modal fade" id="modalCambioFoto" tabindex="-1" aria-labelledby="tituloCambioFoto" aria-hidden="true"
             data-bs-backdrop="static" data-bs-keyboard="false">
            <div class="modal-dialog modal-dialog-centered">
                <div class="modal-content border-0 shadow">
                    <div class="modal-header border-0 pb-1">
                        <h5 class="modal-title fw-bold" id="tituloCambioFoto">Cambiar foto</h5>
                        <button type="button" class="btn-close" data-accion="cancelar" aria-label="Cerrar"></button>
                    </div>
                    <div class="modal-body pt-2">
                        <div class="cf-area" data-ref="area" tabindex="0" aria-label="Área de recorte de la foto">
                            <canvas class="cf-lienzo d-none" data-ref="lienzo"></canvas>
                            <div class="cf-estatica" data-ref="estatica"><img data-ref="fotoEstatica" alt="Foto actual"></div>
                        </div>

                        <div class="cf-controles">
                            <div class="d-flex align-items-center gap-1">
                                <button type="button" class="btn-icono" data-accion="menos" aria-label="Alejar"><i class="fas fa-search-minus"></i></button>
                                <input type="range" class="form-range flex-grow-1" data-ref="barra" min="0" max="1000" value="0" aria-label="Zoom">
                                <button type="button" class="btn-icono" data-accion="mas" aria-label="Acercar"><i class="fas fa-search-plus"></i></button>
                            </div>
                            <div class="cf-modos" role="tablist">
                                <button type="button" class="cf-modo activo" data-modo="zoom" role="tab"><i class="fas fa-search-plus"></i> Zoom</button>
                                <button type="button" class="cf-modo" data-modo="rotar" role="tab"><i class="fas fa-redo"></i> Rotar</button>
                            </div>
                        </div>

                        <p class="small text-secondary mt-3 mb-2" data-ref="ayuda"></p>

                        <button type="button" class="cf-enlace" data-accion="elegir"><i class="fas fa-cloud-upload-alt"></i> <span>Cambiar foto</span></button>
                        <button type="button" class="cf-enlace peligro" data-accion="eliminar"><i class="far fa-trash-alt"></i> <span>Eliminar foto</span></button>
                        <input type="file" class="d-none" data-ref="archivo" accept="image/jpeg,image/png,image/webp">
                    </div>
                    <div class="modal-footer border-0 pt-0">
                        <button type="button" class="btn btn-gold px-4" data-accion="guardar" disabled>Guardar</button>
                        <button type="button" class="btn btn-light border px-3" data-accion="cancelar">Cancelar</button>
                    </div>
                </div>
            </div>
        </div>`;
        document.body.appendChild(div.firstElementChild);

        const raiz = document.getElementById('modalCambioFoto');
        const ref = n => raiz.querySelector(`[data-ref="${n}"]`);
        el = {
            raiz, area: ref('area'), lienzo: ref('lienzo'), estatica: ref('estatica'), fotoEstatica: ref('fotoEstatica'),
            barra: ref('barra'), ayuda: ref('ayuda'), archivo: ref('archivo'),
            guardar: raiz.querySelector('[data-accion="guardar"]'),
            eliminar: raiz.querySelector('[data-accion="eliminar"]'),
            menos: raiz.querySelector('[data-accion="menos"]'),
            mas: raiz.querySelector('[data-accion="mas"]'),
            modos: raiz.querySelectorAll('.cf-modo')
        };
        modal = new bootstrap.Modal(raiz);

        raiz.addEventListener('click', e => {
            const modoBtn = e.target.closest('[data-modo]');
            if (modoBtn && !modoBtn.disabled) { cambiarModo(modoBtn.dataset.modo); return; }
            const b = e.target.closest('[data-accion]');
            if (!b || b.disabled) return;
            switch (b.dataset.accion) {
                case 'cancelar': cerrar(); break;
                case 'guardar': guardar(); break;
                case 'elegir': el.archivo.click(); break;
                case 'eliminar': marcarEliminar(); break;
                case 'menos': modo === 'zoom' ? zoomPor(1 / 1.15) : rotarPor(-90); break;
                case 'mas': modo === 'zoom' ? zoomPor(1.15) : rotarPor(90); break;
            }
        });
        raiz.addEventListener('keydown', e => { if (e.key === 'Escape' && !guardando) { e.preventDefault(); cerrar(); } });

        el.archivo.addEventListener('change', () => {
            const f = el.archivo.files[0];
            el.archivo.value = '';
            if (f) cargarArchivo(f);
        });
        el.barra.addEventListener('input', () => {
            if (!estado) return;
            if (modo === 'zoom') {
                const z = Math.exp(Number(el.barra.value) / 1000 * Math.log(ZOOM_MAXIMO));
                fijarZoom(z);
            } else {
                estado.angulo = Number(el.barra.value);
                limitar(); dibujar();
            }
        });

        raiz.addEventListener('shown.bs.modal', () => { medir(); if (estado) dibujar(); el.area.focus(); });
        window.addEventListener('resize', () => {
            if (raiz.classList.contains('show')) { medir(); if (estado) { limitar(); dibujar(); } }
        });

        configurarPunteros();
        configurarTeclado();
        configurarArrastrarArchivo();
    }

    function cambiarModo(nuevo) {
        modo = nuevo;
        el.modos.forEach(b => b.classList.toggle('activo', b.dataset.modo === modo));
        if (modo === 'zoom') {
            el.barra.min = '0'; el.barra.max = '1000'; el.barra.step = '1';
            el.barra.setAttribute('aria-label', 'Zoom');
            el.menos.innerHTML = '<i class="fas fa-search-minus"></i>'; el.menos.setAttribute('aria-label', 'Alejar');
            el.mas.innerHTML = '<i class="fas fa-search-plus"></i>'; el.mas.setAttribute('aria-label', 'Acercar');
        } else {
            el.barra.min = '-180'; el.barra.max = '180'; el.barra.step = '1';
            el.barra.setAttribute('aria-label', 'Rotación');
            el.menos.innerHTML = '<i class="fas fa-undo"></i>'; el.menos.setAttribute('aria-label', 'Girar a la izquierda');
            el.mas.innerHTML = '<i class="fas fa-redo"></i>'; el.mas.setAttribute('aria-label', 'Girar a la derecha');
        }
        sincronizarBarra();
    }

    function sincronizarBarra() {
        if (!estado) { el.barra.value = modo === 'zoom' ? '0' : '0'; return; }
        el.barra.value = modo === 'zoom'
            ? String(Math.round(Math.log(estado.zoom) / Math.log(ZOOM_MAXIMO) * 1000))
            : String(Math.round(normalizarAngulo(estado.angulo)));
    }

    function actualizarInterfaz() {
        const editable = !!estado;
        el.lienzo.classList.toggle('d-none', !editable);
        el.estatica.classList.toggle('d-none', editable);
        el.area.classList.toggle('editable', editable);
        el.barra.disabled = !editable;
        el.menos.disabled = !editable;
        el.mas.disabled = !editable;
        el.modos.forEach(b => b.disabled = !editable);
        el.guardar.disabled = !pendiente || guardando;
        el.eliminar.classList.toggle('d-none', !(opciones.puedeEliminar && pendiente !== 'eliminar' && !estado));
        el.ayuda.textContent = editable
            ? 'Edita la foto moviéndola dentro del círculo o cambiando su tamaño. Puedes usar el mouse, el dedo o las teclas de dirección, + y − del teclado.'
            : 'Elige una imagen JPG, PNG o WEBP (también puedes arrastrarla aquí). Podrás encuadrarla antes de guardarla.';
        sincronizarBarra();
    }

    // ------------------------------------------------------------ Geometría
    // Estado: imagen, zoom (≥1 sobre el mínimo que cubre el círculo), ángulo en
    // grados y desplazamiento (ox, oy) del centro de la imagen respecto del
    // centro del área.
    function medir() {
        const cuerpo = el.raiz.querySelector('.modal-body');
        const cs = getComputedStyle(cuerpo);
        const disponible = cuerpo.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        const lado = Math.floor(Math.min(300, disponible > 0 ? disponible : 300));
        const dpr = window.devicePixelRatio || 1;
        el.area.style.width = lado + 'px';
        el.area.style.height = lado + 'px';
        el.lienzo.width = Math.round(lado * dpr);
        el.lienzo.height = Math.round(lado * dpr);
        const tamFoto = Math.round(lado - 24);
        el.fotoEstatica.style.width = tamFoto + 'px';
        el.fotoEstatica.style.height = tamFoto + 'px';
        if (estado && estado.lado) {
            const k = lado / estado.lado;
            estado.ox *= k; estado.oy *= k;
        }
        if (estado) { estado.lado = lado; estado.dpr = dpr; }
        medir.lado = lado; medir.dpr = dpr;
    }

    const radio = () => estado.lado / 2 - 12;
    const ancho = () => estado.img.naturalWidth || estado.img.width;
    const alto = () => estado.img.naturalHeight || estado.img.height;
    const rad = g => g * Math.PI / 180;
    const normalizarAngulo = g => { let a = ((g + 180) % 360 + 360) % 360 - 180; return a === -180 ? 180 : a; };

    // Escala con la que el lado menor de la imagen mide el diámetro del círculo.
    function escala() { return (2 * radio()) / Math.min(ancho(), alto()) * estado.zoom; }

    // Mantiene el círculo siempre cubierto por la imagen (también girada): se
    // pasa el centro del círculo al sistema de la imagen y se acota ahí.
    function limitar() {
        const s = escala(), r = radio();
        const t = rad(estado.angulo), cos = Math.cos(t), sin = Math.sin(t);
        const vx = -estado.ox, vy = -estado.oy;                 // imagen -> centro del círculo
        let lx = vx * cos + vy * sin, ly = -vx * sin + vy * cos; // girado -θ
        const mx = Math.max(0, ancho() * s / 2 - r), my = Math.max(0, alto() * s / 2 - r);
        lx = Math.max(-mx, Math.min(mx, lx));
        ly = Math.max(-my, Math.min(my, ly));
        estado.ox = -(lx * cos - ly * sin);
        estado.oy = -(lx * sin + ly * cos);
    }

    function fijarZoom(z, px, py) {
        const c = estado.lado / 2;
        px = px ?? c; py = py ?? c;
        const anterior = estado.zoom;
        estado.zoom = Math.min(ZOOM_MAXIMO, Math.max(1, z));
        const f = estado.zoom / anterior;
        const cx = c + estado.ox, cy = c + estado.oy;
        estado.ox = px + (cx - px) * f - c;
        estado.oy = py + (cy - py) * f - c;
        limitar(); sincronizarBarra(); dibujar();
    }
    const zoomPor = f => estado && fijarZoom(estado.zoom * f);

    function rotarPor(g) {
        if (!estado) return;
        estado.angulo = normalizarAngulo(estado.angulo + g);
        limitar(); sincronizarBarra(); dibujar();
    }

    function moverPor(dx, dy) {
        estado.ox += dx; estado.oy += dy;
        limitar(); dibujar();
    }

    function pintarImagen(ctx, k, desplazamiento) {
        const c = estado.lado / 2, s = escala() * k;
        ctx.save();
        ctx.translate((c + estado.ox) * k - desplazamiento, (c + estado.oy) * k - desplazamiento);
        ctx.rotate(rad(estado.angulo));
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(estado.img, -ancho() * s / 2, -alto() * s / 2, ancho() * s, alto() * s);
        ctx.restore();
    }

    function dibujar() {
        const { lado, dpr } = estado;
        const ctx = el.lienzo.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#e5e7eb';
        ctx.fillRect(0, 0, lado, lado);
        pintarImagen(ctx, 1, 0);

        // Velo claro fuera del círculo (como Outlook) y borde blanco.
        const c = lado / 2, r = radio();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
        ctx.beginPath();
        ctx.rect(0, 0, lado, lado);
        ctx.arc(c, c, r, 0, Math.PI * 2, true);
        ctx.fill('evenodd');
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(c, c, r, 0, Math.PI * 2);
        ctx.stroke();
    }

    // ----------------------------------------------------------- Interacción
    function configurarPunteros() {
        const area = el.area, punteros = new Map();
        let distInicial = 0, zoomInicial = 1;
        const pos = e => { const b = area.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };

        area.addEventListener('pointerdown', e => {
            if (!estado) return;
            area.setPointerCapture(e.pointerId);
            punteros.set(e.pointerId, pos(e));
            area.classList.add('arrastrando');
            if (punteros.size === 2) {
                const [a, b] = [...punteros.values()];
                distInicial = Math.hypot(a.x - b.x, a.y - b.y);
                zoomInicial = estado.zoom;
            }
        });
        area.addEventListener('pointermove', e => {
            if (!estado || !punteros.has(e.pointerId)) return;
            const antes = punteros.get(e.pointerId), ahora = pos(e);
            punteros.set(e.pointerId, ahora);
            if (punteros.size === 1) moverPor(ahora.x - antes.x, ahora.y - antes.y);
            else if (punteros.size === 2 && distInicial > 0) {
                const [a, b] = [...punteros.values()];
                fijarZoom(zoomInicial * Math.hypot(a.x - b.x, a.y - b.y) / distInicial, (a.x + b.x) / 2, (a.y + b.y) / 2);
            }
        });
        const soltar = e => {
            punteros.delete(e.pointerId);
            if (punteros.size < 2) distInicial = 0;
            if (!punteros.size) area.classList.remove('arrastrando');
        };
        area.addEventListener('pointerup', soltar);
        area.addEventListener('pointercancel', soltar);
        area.addEventListener('wheel', e => {
            if (!estado) return;
            e.preventDefault();
            const p = pos(e);
            fijarZoom(estado.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), p.x, p.y);
        }, { passive: false });
    }

    function configurarTeclado() {
        el.area.addEventListener('keydown', e => {
            if (!estado) return;
            const paso = e.shiftKey ? 30 : 8;
            const acciones = {
                ArrowLeft: () => moverPor(-paso, 0), ArrowRight: () => moverPor(paso, 0),
                ArrowUp: () => moverPor(0, -paso), ArrowDown: () => moverPor(0, paso),
                '+': () => zoomPor(1.1), '=': () => zoomPor(1.1), '-': () => zoomPor(1 / 1.1),
                r: () => rotarPor(90), R: () => rotarPor(-90)
            };
            if (acciones[e.key]) { e.preventDefault(); acciones[e.key](); }
        });
    }

    function configurarArrastrarArchivo() {
        const zona = el.raiz.querySelector('.modal-content');
        ['dragenter', 'dragover'].forEach(t => zona.addEventListener(t, e => {
            if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
            e.preventDefault(); el.area.classList.add('soltar-aqui');
        }));
        ['dragleave', 'drop'].forEach(t => zona.addEventListener(t, () => el.area.classList.remove('soltar-aqui')));
        zona.addEventListener('drop', e => {
            const f = e.dataTransfer?.files?.[0];
            if (!f) return;
            e.preventDefault();
            cargarArchivo(f);
        });
    }

    // ------------------------------------------------------------------ Flujo
    function avisar(msg) {
        if (typeof EnviarMensaje === 'function') EnviarMensaje(0, msg); else alert(msg);
    }

    function cargarArchivo(archivo) {
        if (!/^image\/(jpeg|png|webp)$/i.test(archivo.type)) { avisar('Formato no permitido. Usa JPG, PNG o WEBP.'); return; }
        if (archivo.size > MB_MAXIMO_ORIGINAL * 1024 * 1024) { avisar(`La imagen es demasiado grande (máximo ${MB_MAXIMO_ORIGINAL} MB).`); return; }

        const url = URL.createObjectURL(archivo);
        const img = new Image();
        img.onload = () => {
            liberar();
            estado = { img, url, zoom: 1, angulo: 0, ox: 0, oy: 0, lado: medir.lado, dpr: medir.dpr };
            pendiente = 'nueva';
            cambiarModo('zoom');
            actualizarInterfaz();
            dibujar();
            el.area.focus();
        };
        img.onerror = () => { URL.revokeObjectURL(url); avisar('No se pudo leer la imagen. Prueba con otro archivo.'); };
        img.src = url;
    }

    function marcarEliminar() {
        liberar();
        pendiente = 'eliminar';
        el.fotoEstatica.src = FOTO_DEFECTO;
        actualizarInterfaz();
    }

    function liberar() {
        if (estado && estado.url) URL.revokeObjectURL(estado.url);
        estado = null;
    }

    function exportar() {
        return new Promise(ok => {
            const salida = document.createElement('canvas');
            salida.width = salida.height = TAMANO_SALIDA;
            const ctx = salida.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, TAMANO_SALIDA, TAMANO_SALIDA);
            const r = radio(), k = TAMANO_SALIDA / (2 * r);
            pintarImagen(ctx, k, (estado.lado / 2 - r) * k);
            salida.toBlob(ok, 'image/jpeg', CALIDAD_JPEG);
        });
    }

    async function guardar() {
        if (!pendiente || guardando) return;
        guardando = true;
        const textoOriginal = el.guardar.innerHTML;
        el.guardar.disabled = true;
        el.guardar.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Guardando';
        try {
            let ok;
            if (pendiente === 'nueva') ok = await opciones.onGuardar(await exportar());
            else ok = await opciones.onEliminar();
            if (ok !== false) cerrar(true);
        } finally {
            guardando = false;
            el.guardar.innerHTML = textoOriginal;
            if (el.raiz.classList.contains('show')) actualizarInterfaz();
        }
    }

    function cerrar(forzar) {
        if (guardando && !forzar) return;
        liberar();
        pendiente = null;
        modal.hide();
    }

    window.abrirCambioFoto = function (opts) {
        crearModal();
        opciones = Object.assign({ fotoActual: FOTO_DEFECTO, puedeEliminar: false,
            onGuardar: async () => true, onEliminar: async () => true }, opts || {});
        liberar();
        pendiente = null;
        el.fotoEstatica.referrerPolicy = 'no-referrer';
        el.fotoEstatica.onerror = () => { el.fotoEstatica.onerror = null; el.fotoEstatica.src = FOTO_DEFECTO; };
        el.fotoEstatica.src = opciones.fotoActual || FOTO_DEFECTO;
        cambiarModo('zoom');
        actualizarInterfaz();
        modal.show();
    };
})();
