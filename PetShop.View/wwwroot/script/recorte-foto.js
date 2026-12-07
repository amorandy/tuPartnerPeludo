/*
 * Editor de recorte de foto de perfil (sin librerías externas).
 *
 *   const blob = await abrirRecorteFoto(archivo);   // null si el usuario cancela
 *
 * Muestra la imagen en un modal con una guía circular. El usuario la arrastra
 * para encuadrarla, hace zoom (barra, rueda del mouse o pellizco) y la gira.
 * Devuelve un JPEG cuadrado de 512x512 (normalmente < 150 KB), así la foto
 * original puede pesar más de 2 MB: lo que se sube es el recorte.
 */
(function () {
    const TAMANO_SALIDA = 512;     // px del JPEG resultante
    const CALIDAD_JPEG = 0.9;
    const ZOOM_MAXIMO = 4;         // veces sobre el tamaño mínimo que cubre el área
    const MB_MAXIMO_ORIGINAL = 20; // límite del archivo original (solo para no colgar el navegador)

    let modal, elementos, estado, resolver;

    function crearModal() {
        if (modal) return;

        const estilos = document.createElement('style');
        estilos.textContent = `
            #modalRecorteFoto .recorte-area { position: relative; margin: 0 auto; touch-action: none;
                cursor: grab; border-radius: 12px; overflow: hidden; background: #1f2937; user-select: none; }
            #modalRecorteFoto .recorte-area.arrastrando { cursor: grabbing; }
            #modalRecorteFoto canvas.recorte-lienzo { display: block; width: 100%; height: 100%; }
            #modalRecorteFoto .recorte-previa { width: 72px; height: 72px; border-radius: 50%;
                border: 2px solid #e5e7eb; overflow: hidden; flex: 0 0 auto; }
            #modalRecorteFoto .recorte-previa canvas { width: 100%; height: 100%; display: block; }
            #modalRecorteFoto input[type=range] { accent-color: #9e8123; }
            #modalRecorteFoto .btn-gold { background-color: #9e8123; color: #fff; border: none; }
            #modalRecorteFoto .btn-gold:hover { background-color: #82691b; color: #fff; }
        `;
        document.head.appendChild(estilos);

        const contenedor = document.createElement('div');
        contenedor.innerHTML = `
        <div class="modal fade" id="modalRecorteFoto" tabindex="-1" aria-labelledby="tituloRecorteFoto" aria-hidden="true"
             data-bs-backdrop="static" data-bs-keyboard="false">
            <div class="modal-dialog modal-dialog-centered">
                <div class="modal-content border-0 shadow" style="border-radius: 16px;">
                    <div class="modal-header border-0 pb-0">
                        <h5 class="modal-title fw-bold" id="tituloRecorteFoto">Ajusta tu foto de perfil</h5>
                        <button type="button" class="btn-close" data-accion="cancelar" aria-label="Cerrar"></button>
                    </div>
                    <div class="modal-body">
                        <p class="text-muted small mb-3">Arrastra la imagen para encuadrarla y usa el zoom para acercarla.
                            Lo que quede dentro del círculo será tu foto.</p>
                        <div class="recorte-area" data-ref="area">
                            <canvas class="recorte-lienzo" data-ref="lienzo"></canvas>
                        </div>
                        <div class="d-flex align-items-center gap-2 mt-3">
                            <button type="button" class="btn btn-sm btn-light border" data-accion="alejar" title="Alejar" aria-label="Alejar">
                                <i class="fas fa-search-minus"></i></button>
                            <input type="range" class="form-range flex-grow-1" min="0" max="1000" value="0" data-ref="zoom" aria-label="Zoom">
                            <button type="button" class="btn btn-sm btn-light border" data-accion="acercar" title="Acercar" aria-label="Acercar">
                                <i class="fas fa-search-plus"></i></button>
                            <button type="button" class="btn btn-sm btn-light border ms-2" data-accion="girar" title="Girar 90°" aria-label="Girar 90 grados">
                                <i class="fas fa-redo"></i></button>
                        </div>
                        <div class="d-flex align-items-center gap-3 mt-3">
                            <div class="recorte-previa"><canvas width="144" height="144" data-ref="previa"></canvas></div>
                            <small class="text-muted">Vista previa: así se verá en tu perfil y en el menú.</small>
                        </div>
                    </div>
                    <div class="modal-footer border-0 pt-0">
                        <button type="button" class="btn btn-light border" data-accion="cancelar">Cancelar</button>
                        <button type="button" class="btn btn-gold px-4" data-accion="guardar">
                            <i class="fas fa-check me-1"></i> Guardar foto</button>
                    </div>
                </div>
            </div>
        </div>`;
        document.body.appendChild(contenedor.firstElementChild);

        const raiz = document.getElementById('modalRecorteFoto');
        const ref = nombre => raiz.querySelector(`[data-ref="${nombre}"]`);
        elementos = { raiz, area: ref('area'), lienzo: ref('lienzo'), zoom: ref('zoom'), previa: ref('previa') };
        modal = new bootstrap.Modal(raiz);

        raiz.addEventListener('click', e => {
            const boton = e.target.closest('[data-accion]');
            if (!boton) return;
            const accion = boton.dataset.accion;
            if (accion === 'cancelar') terminar(null);
            else if (accion === 'guardar') guardar();
            else if (accion === 'acercar') cambiarZoom(estado.zoom * 1.15);
            else if (accion === 'alejar') cambiarZoom(estado.zoom / 1.15);
            else if (accion === 'girar') girar();
        });
        elementos.zoom.addEventListener('input', () => cambiarZoom(zoomDesdeBarra(), false));
        raiz.addEventListener('shown.bs.modal', () => { medirArea(); encuadrarInicial(); });
        window.addEventListener('resize', () => { if (estado && raiz.classList.contains('show')) { medirArea(); limitar(); dibujar(); } });
        raiz.addEventListener('keydown', e => {
            if (e.key === 'Escape') { e.preventDefault(); terminar(null); }
        });

        configurarArrastre();
    }

    // --- Estado y geometría -------------------------------------------------
    // El estado guarda el centro de la imagen (cx, cy) en coordenadas del área
    // visible, el zoom (factor sobre el mínimo que cubre el área) y la rotación.

    function medirArea() {
        const cuerpo = elementos.raiz.querySelector('.modal-body');
        const estilo = getComputedStyle(cuerpo);
        const disponible = cuerpo.clientWidth - parseFloat(estilo.paddingLeft) - parseFloat(estilo.paddingRight);
        const ancho = Math.floor(Math.min(360, disponible > 0 ? disponible : 360));
        const dpr = window.devicePixelRatio || 1;
        elementos.area.style.width = ancho + 'px';
        elementos.area.style.height = ancho + 'px';
        elementos.lienzo.width = Math.round(ancho * dpr);
        elementos.lienzo.height = Math.round(ancho * dpr);
        const viejo = estado.lado || ancho;
        estado.cx = estado.cx * (ancho / viejo);
        estado.cy = estado.cy * (ancho / viejo);
        estado.lado = ancho;
        estado.dpr = dpr;
    }

    function radioGuia() { return estado.lado * 0.45; }

    // Tamaño de la imagen ya rotada (90/270 intercambian ancho y alto).
    function dimensionesRotadas() {
        const girada = estado.rotacion % 180 !== 0;
        return girada
            ? { w: estado.img.naturalHeight || estado.img.height, h: estado.img.naturalWidth || estado.img.width }
            : { w: estado.img.naturalWidth || estado.img.width, h: estado.img.naturalHeight || estado.img.height };
    }

    // Escala mínima: la imagen cubre completo el cuadrado del círculo guía.
    function escalaMinima() {
        const { w, h } = dimensionesRotadas();
        const diametro = radioGuia() * 2;
        return Math.max(diametro / w, diametro / h);
    }

    function escalaActual() { return escalaMinima() * estado.zoom; }

    function encuadrarInicial() {
        estado.zoom = 1;
        estado.cx = estado.lado / 2;
        estado.cy = estado.lado / 2;
        sincronizarBarra();
        dibujar();
    }

    // Impide dejar huecos dentro del círculo guía.
    function limitar() {
        const { w, h } = dimensionesRotadas();
        const s = escalaActual();
        const mitadW = (w * s) / 2, mitadH = (h * s) / 2;
        const centro = estado.lado / 2, r = radioGuia();
        estado.cx = Math.min(centro - r + mitadW, Math.max(centro + r - mitadW, estado.cx));
        estado.cy = Math.min(centro - r + mitadH, Math.max(centro + r - mitadH, estado.cy));
    }

    function zoomDesdeBarra() {
        // Barra logarítmica: se siente pareja al acercar y alejar.
        const t = Number(elementos.zoom.value) / 1000;
        return Math.exp(t * Math.log(ZOOM_MAXIMO));
    }

    function sincronizarBarra() {
        elementos.zoom.value = String(Math.round(Math.log(estado.zoom) / Math.log(ZOOM_MAXIMO) * 1000));
    }

    // Zoom manteniendo fijo un punto (por defecto el centro del área).
    function cambiarZoom(nuevo, actualizarBarra = true, px = estado.lado / 2, py = estado.lado / 2) {
        const anterior = estado.zoom;
        estado.zoom = Math.min(ZOOM_MAXIMO, Math.max(1, nuevo));
        const factor = estado.zoom / anterior;
        estado.cx = px + (estado.cx - px) * factor;
        estado.cy = py + (estado.cy - py) * factor;
        limitar();
        if (actualizarBarra) sincronizarBarra();
        dibujar();
    }

    function girar() {
        estado.rotacion = (estado.rotacion + 90) % 360;
        estado.cx = estado.lado / 2;
        estado.cy = estado.lado / 2;
        limitar();
        dibujar();
    }

    // Dibuja la imagen con el encuadre actual sobre un contexto de lado "lado".
    function pintarImagen(ctx, lado, escalaLado) {
        const s = escalaActual() * escalaLado;
        const iw = estado.img.naturalWidth || estado.img.width;
        const ih = estado.img.naturalHeight || estado.img.height;
        ctx.save();
        ctx.translate(estado.cx * escalaLado, estado.cy * escalaLado);
        ctx.rotate(estado.rotacion * Math.PI / 180);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(estado.img, -iw * s / 2, -ih * s / 2, iw * s, ih * s);
        ctx.restore();
    }

    function dibujar() {
        const ctx = elementos.lienzo.getContext('2d');
        const { lado, dpr } = estado;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, lado, lado);
        pintarImagen(ctx, lado, 1);

        // Oscurece fuera del círculo guía.
        const centro = lado / 2, r = radioGuia();
        ctx.save();
        ctx.fillStyle = 'rgba(17, 24, 39, 0.6)';
        ctx.beginPath();
        ctx.rect(0, 0, lado, lado);
        ctx.arc(centro, centro, r, 0, Math.PI * 2, true);
        ctx.fill('evenodd');
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(centro, centro, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        // Vista previa pequeña con el recorte final.
        const pctx = elementos.previa.getContext('2d');
        recortar(pctx, elementos.previa.width);
    }

    // Copia en ctx (cuadrado de "tamano" px) solo el cuadrado del círculo guía.
    function recortar(ctx, tamano) {
        const r = radioGuia();
        const factor = tamano / (r * 2);
        const desplazamiento = (estado.lado / 2 - r) * factor;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = '#ffffff'; // fondo para PNG con transparencia
        ctx.fillRect(0, 0, tamano, tamano);
        ctx.translate(-desplazamiento, -desplazamiento);
        pintarImagen(ctx, estado.lado * factor, factor);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
    }

    // --- Arrastre (mouse y táctil) y zoom con rueda / pellizco --------------
    function configurarArrastre() {
        const area = elementos.area;
        const punteros = new Map();
        let distanciaInicial = 0, zoomInicial = 1;

        const posicion = e => {
            const rect = area.getBoundingClientRect();
            return { x: e.clientX - rect.left, y: e.clientY - rect.top };
        };

        area.addEventListener('pointerdown', e => {
            area.setPointerCapture(e.pointerId);
            punteros.set(e.pointerId, posicion(e));
            area.classList.add('arrastrando');
            if (punteros.size === 2) {
                const [a, b] = [...punteros.values()];
                distanciaInicial = Math.hypot(a.x - b.x, a.y - b.y);
                zoomInicial = estado.zoom;
            }
        });

        area.addEventListener('pointermove', e => {
            if (!punteros.has(e.pointerId)) return;
            const anterior = punteros.get(e.pointerId);
            const actual = posicion(e);
            punteros.set(e.pointerId, actual);

            if (punteros.size === 1) {
                estado.cx += actual.x - anterior.x;
                estado.cy += actual.y - anterior.y;
                limitar();
                dibujar();
            } else if (punteros.size === 2 && distanciaInicial > 0) {
                const [a, b] = [...punteros.values()];
                const distancia = Math.hypot(a.x - b.x, a.y - b.y);
                cambiarZoom(zoomInicial * distancia / distanciaInicial, true, (a.x + b.x) / 2, (a.y + b.y) / 2);
            }
        });

        const soltar = e => {
            punteros.delete(e.pointerId);
            if (punteros.size < 2) distanciaInicial = 0;
            if (punteros.size === 0) area.classList.remove('arrastrando');
        };
        area.addEventListener('pointerup', soltar);
        area.addEventListener('pointercancel', soltar);

        area.addEventListener('wheel', e => {
            e.preventDefault();
            const p = posicion(e);
            cambiarZoom(estado.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), true, p.x, p.y);
        }, { passive: false });
    }

    // --- Flujo ---------------------------------------------------------------
    function guardar() {
        const salida = document.createElement('canvas');
        salida.width = TAMANO_SALIDA;
        salida.height = TAMANO_SALIDA;
        recortar(salida.getContext('2d'), TAMANO_SALIDA);
        salida.toBlob(blob => terminar(blob), 'image/jpeg', CALIDAD_JPEG);
    }

    function terminar(resultado) {
        if (estado && estado.url) URL.revokeObjectURL(estado.url);
        estado = null;
        modal.hide();
        if (resolver) { const r = resolver; resolver = null; r(resultado); }
    }

    function cargarImagen(archivo) {
        return new Promise((ok, error) => {
            const url = URL.createObjectURL(archivo);
            const img = new Image();
            img.onload = () => ok({ img, url });
            img.onerror = () => { URL.revokeObjectURL(url); error(new Error('imagen no válida')); };
            img.src = url;
        });
    }

    window.abrirRecorteFoto = async function (archivo) {
        if (!archivo || !/^image\/(jpeg|png|webp)$/i.test(archivo.type)) {
            throw new Error('Formato no permitido. Usa JPG, PNG o WEBP.');
        }
        if (archivo.size > MB_MAXIMO_ORIGINAL * 1024 * 1024) {
            throw new Error(`La imagen es demasiado grande (máximo ${MB_MAXIMO_ORIGINAL} MB).`);
        }

        crearModal();
        let cargada;
        try {
            cargada = await cargarImagen(archivo);
        } catch (e) {
            throw new Error('No se pudo leer la imagen. Prueba con otro archivo.');
        }

        estado = { img: cargada.img, url: cargada.url, zoom: 1, rotacion: 0, cx: 0, cy: 0, lado: 0, dpr: 1 };
        return new Promise(ok => {
            resolver = ok;
            modal.show(); // al mostrarse se mide el área y se dibuja (shown.bs.modal)
        });
    };
})();
