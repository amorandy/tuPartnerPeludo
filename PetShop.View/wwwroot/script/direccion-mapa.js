/*
 * Buscador de direcciones con sugerencias y mapa (OpenStreetMap, gratis y sin API key).
 *
 *   - Sugerencias: Photon (photon.komoot.io), pensado para "buscar mientras se escribe".
 *     En Chile la numeración de OSM es incompleta, así que se busca la calle y se
 *     le agrega el número que escribió el usuario ("agustinas 1022" -> "Agustinas 1022, Santiago").
 *   - Mapa: Leaflet + teselas de OpenStreetMap, cargados solo cuando se usa.
 *     Clic en el mapa o mover el marcador completa la dirección (geocodificación inversa).
 *   - "Usar mi ubicación": geolocalización del navegador (el usuario debe aceptar).
 *
 *   const selector = SelectorDireccion.crear({ input, contenedorMapa, botonUbicacion });
 *   selector.establecerTexto('Agustinas 1022, Santiago');  // al editar
 *   selector.limpiar();
 *   selector.refrescarMapa();                              // al mostrar el modal
 */
(function () {
    const PHOTON = 'https://photon.komoot.io';
    const LIMITES_CHILE = '-76,-56.5,-66,-17.4';           // oeste,sur,este,norte
    const CENTRO_INICIAL = [-33.4489, -70.6693];           // Santiago
    const LEAFLET_CSS = { href: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css', sri: 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=' };
    const LEAFLET_JS = { src: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js', sri: 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=' };

    let promesaLeaflet = null;
    function cargarLeaflet() {
        if (window.L) return Promise.resolve(window.L);
        if (promesaLeaflet) return promesaLeaflet;
        promesaLeaflet = new Promise((ok, error) => {
            const css = document.createElement('link');
            css.rel = 'stylesheet'; css.href = LEAFLET_CSS.href; css.integrity = LEAFLET_CSS.sri; css.crossOrigin = '';
            document.head.appendChild(css);
            const js = document.createElement('script');
            js.src = LEAFLET_JS.src; js.integrity = LEAFLET_JS.sri; js.crossOrigin = '';
            js.onload = () => ok(window.L);
            js.onerror = () => { promesaLeaflet = null; error(new Error('No se pudo cargar el mapa.')); };
            document.head.appendChild(js);
        });
        return promesaLeaflet;
    }

    const esc = v => (typeof escaparHtml === 'function') ? escaparHtml(v) : String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    // Separa el número de calle de lo escrito. Se toma el primer número que tenga
    // texto antes (en Chile: "calle número") y se descarta lo que sigue (depto, oficina):
    //   "agustinas 1022 516"  -> { texto: "agustinas", numero: "1022" }
    //   "10 de julio 450"     -> { texto: "10 de julio", numero: "450" }
    function separarNumero(consulta) {
        const limpio = String(consulta || '').replace(/[,#]/g, ' ').replace(/\s+/g, ' ').trim();
        const patron = /\b(?:n[°º]\s*)?(\d{1,6}[a-zA-Z]?)\b/g;
        let m;
        while ((m = patron.exec(limpio)) !== null) {
            const antes = limpio.slice(0, m.index).replace(/\b(n[°º]?|nro|numero|número)\.?\s*$/i, '').trim();
            if (/[a-záéíóúñü]/i.test(antes)) return { texto: antes, numero: m[1] };
        }
        return { texto: limpio, numero: '' };
    }

    const comunaDe = p => p.city || p.locality || p.district || p.county || '';

    // Convierte un resultado de Photon en { titulo, detalle, direccion, lat, lon }
    function aSugerencia(f, numeroUsuario) {
        const p = f.properties || {};
        const [lon, lat] = f.geometry.coordinates;
        const esCalle = p.osm_key === 'highway';
        const calle = p.street || (esCalle ? p.name : '');
        const numero = p.housenumber || numeroUsuario || '';
        const comuna = comunaDe(p);
        const region = p.state || '';

        let linea = calle ? `${calle}${numero ? ' ' + numero : ''}` : (p.name || '');
        const direccion = [linea, comuna].filter(Boolean).join(', ');
        // Lugares con nombre propio (edificios, comercios): se muestra el nombre arriba.
        const titulo = !esCalle && p.name && p.name !== calle ? p.name : linea;
        const detalle = [titulo !== linea ? linea : '', comuna, region].filter(Boolean).join(', ');
        return { titulo, detalle, direccion, lat, lon, calle, numero, comuna, conNumeroExacto: !!p.housenumber };
    }

    async function buscarPhoton(texto, senal) {
        const url = `${PHOTON}/api/?q=${encodeURIComponent(texto)}&limit=8&bbox=${LIMITES_CHILE}&lat=${CENTRO_INICIAL[0]}&lon=${CENTRO_INICIAL[1]}`;
        const r = await fetch(url, { signal: senal });
        if (!r.ok) throw new Error('Servicio de direcciones no disponible');
        return (await r.json()).features || [];
    }

    async function inversaPhoton(lat, lon) {
        const r = await fetch(`${PHOTON}/reverse?lat=${lat}&lon=${lon}&limit=1`);
        if (!r.ok) return null;
        const f = ((await r.json()).features || [])[0];
        return f ? aSugerencia(f, '') : null;
    }

    function crear({ input, contenedorMapa, botonUbicacion, onCambio }) {
        let mapa = null, marcador = null, controlador = null, temporizador = null;
        let sugerencias = [], indiceActivo = -1;

        // Lista de sugerencias bajo el input
        const lista = document.createElement('div');
        lista.className = 'list-group position-absolute w-100 shadow-sm d-none';
        lista.style.cssText = 'z-index: 1080; top: 100%; left: 0; max-height: 260px; overflow-y: auto;';
        lista.setAttribute('role', 'listbox');
        // Fuera del .input-group para no romper sus bordes redondeados.
        const grupo = input.closest('.input-group') || input;
        const anclaLista = document.createElement('div');
        anclaLista.style.position = 'relative';
        grupo.insertAdjacentElement('afterend', anclaLista);
        anclaLista.appendChild(lista);
        lista.style.top = '0';
        input.setAttribute('autocomplete', 'off');
        input.setAttribute('role', 'combobox');
        input.setAttribute('aria-autocomplete', 'list');

        const aviso = document.createElement('div');
        aviso.className = 'form-text small';
        input.parentElement.parentElement.appendChild(aviso);
        const mostrarAviso = (texto, tipo = 'muted') => { aviso.className = `form-text small text-${tipo}`; aviso.textContent = texto || ''; };

        function ocultarLista() { lista.classList.add('d-none'); indiceActivo = -1; input.setAttribute('aria-expanded', 'false'); }

        function pintarLista(items, mensajeVacio) {
            sugerencias = items;
            indiceActivo = -1;
            if (!items.length) {
                lista.innerHTML = mensajeVacio ? `<div class="list-group-item small text-muted">${esc(mensajeVacio)}</div>` : '';
                lista.classList.toggle('d-none', !mensajeVacio);
                return;
            }
            lista.innerHTML = items.map((s, i) => `
                <button type="button" class="list-group-item list-group-item-action py-2" role="option" data-i="${i}">
                    <div class="small fw-semibold"><i class="fas fa-map-marker-alt text-danger me-2"></i>${esc(s.titulo)}</div>
                    <div class="small text-muted ms-4">${esc(s.detalle)}</div>
                </button>`).join('') +
                '<div class="list-group-item py-1 text-end" style="font-size:.7rem;color:#9ca3af">Datos © OpenStreetMap</div>';
            lista.classList.remove('d-none');
            input.setAttribute('aria-expanded', 'true');
        }

        function resaltar(i) {
            const botones = lista.querySelectorAll('[data-i]');
            botones.forEach(b => b.classList.toggle('active', Number(b.dataset.i) === i));
            indiceActivo = i;
            if (botones[i]) botones[i].scrollIntoView({ block: 'nearest' });
        }

        async function buscar() {
            const consulta = input.value.trim();
            if (consulta.length < 4) { ocultarLista(); return; }
            const { texto, numero } = separarNumero(consulta);
            if (texto.length < 3) { ocultarLista(); return; }

            if (controlador) controlador.abort();
            controlador = new AbortController();
            try {
                const features = await buscarPhoton(texto, controlador.signal);
                // Una sugerencia por calle/lugar y comuna (OSM divide las calles en tramos).
                const vistos = new Set();
                const items = [];
                for (const f of features) {
                    const s = aSugerencia(f, numero);
                    const clave = `${s.titulo}|${s.comuna}`.toLowerCase();
                    if (!s.direccion || vistos.has(clave)) continue;
                    vistos.add(clave);
                    items.push(s);
                    if (items.length === 5) break;
                }
                pintarLista(items, 'Sin coincidencias. Puedes escribir la dirección a mano o marcarla en el mapa.');
            } catch (e) {
                if (e.name !== 'AbortError') pintarLista([], 'No se pudo consultar el buscador. Escribe la dirección a mano.');
            }
        }

        async function elegir(s) {
            ocultarLista();
            input.value = s.direccion;
            if (!s.numero) mostrarAviso('Agrega el número de la calle (ej. "Agustinas 1022").', 'warning');
            else if (!s.conNumeroExacto) mostrarAviso('Revisa en el mapa que la ubicación sea correcta; puedes mover el marcador.', 'muted');
            else mostrarAviso('');
            await ubicarEnMapa(s.lat, s.lon, 17);
            if (onCambio) onCambio(s);
        }

        // --- mapa --------------------------------------------------------------
        async function asegurarMapa() {
            if (mapa) return mapa;
            const L = await cargarLeaflet();
            mapa = L.map(contenedorMapa, { scrollWheelZoom: false }).setView(CENTRO_INICIAL, 11);
            L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                maxZoom: 19,
                attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
            }).addTo(mapa);
            mapa.on('click', e => moverMarcador(e.latlng.lat, e.latlng.lng, true));
            return mapa;
        }

        async function ubicarEnMapa(lat, lon, zoom) {
            try {
                const m = await asegurarMapa();
                m.invalidateSize();
                m.setView([lat, lon], zoom || m.getZoom());
                moverMarcador(lat, lon, false);
            } catch (e) {
                mostrarAviso(e.message, 'danger');
            }
        }

        function moverMarcador(lat, lon, completarTexto) {
            const L = window.L;
            if (!marcador) {
                marcador = L.marker([lat, lon], { draggable: true, autoPan: true }).addTo(mapa);
                marcador.on('dragend', () => {
                    const p = marcador.getLatLng();
                    completarDesdeMapa(p.lat, p.lng);
                });
            } else {
                marcador.setLatLng([lat, lon]);
            }
            if (completarTexto) completarDesdeMapa(lat, lon);
        }

        async function completarDesdeMapa(lat, lon) {
            mostrarAviso('Buscando la dirección del punto marcado...');
            try {
                const s = await inversaPhoton(lat, lon);
                if (!s || !s.direccion) { mostrarAviso('No encontramos una dirección en ese punto. Escríbela a mano.', 'warning'); return; }
                // Si es la misma calle que ya estaba escrita y OSM no conoce el número, se conserva el del usuario.
                const actual = separarNumero(input.value.split(',')[0] || '');
                if (!s.conNumeroExacto && actual.numero && s.calle && actual.texto.toLowerCase() === s.calle.toLowerCase()) {
                    s.numero = actual.numero;
                    s.direccion = [`${s.calle} ${actual.numero}`, s.comuna].filter(Boolean).join(', ');
                }
                input.value = s.direccion;
                mostrarAviso(s.numero ? 'Dirección actualizada desde el mapa.' : 'Agrega el número de la calle.', s.numero ? 'success' : 'warning');
                if (onCambio) onCambio(s);
            } catch (e) {
                mostrarAviso('No se pudo obtener la dirección del mapa.', 'warning');
            }
        }

        // --- eventos -------------------------------------------------------------
        input.addEventListener('input', () => {
            clearTimeout(temporizador);
            mostrarAviso('');
            temporizador = setTimeout(buscar, 350);
        });
        input.addEventListener('keydown', e => {
            if (lista.classList.contains('d-none') || !sugerencias.length) return;
            if (e.key === 'ArrowDown') { e.preventDefault(); resaltar(Math.min(sugerencias.length - 1, indiceActivo + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); resaltar(Math.max(0, indiceActivo - 1)); }
            else if (e.key === 'Enter' && indiceActivo >= 0) { e.preventDefault(); elegir(sugerencias[indiceActivo]); }
            else if (e.key === 'Escape') { e.stopPropagation(); ocultarLista(); }
        });
        lista.addEventListener('mousedown', e => e.preventDefault()); // no perder el foco del input
        lista.addEventListener('click', e => {
            const b = e.target.closest('[data-i]');
            if (b) elegir(sugerencias[Number(b.dataset.i)]);
        });
        input.addEventListener('blur', () => setTimeout(ocultarLista, 150));

        if (botonUbicacion) {
            botonUbicacion.addEventListener('click', () => {
                if (!navigator.geolocation) { mostrarAviso('Tu navegador no permite obtener la ubicación.', 'warning'); return; }
                const original = botonUbicacion.innerHTML;
                botonUbicacion.disabled = true;
                botonUbicacion.innerHTML = '<span class="spinner-border spinner-border-sm"></span>';
                navigator.geolocation.getCurrentPosition(async pos => {
                    botonUbicacion.disabled = false; botonUbicacion.innerHTML = original;
                    await ubicarEnMapa(pos.coords.latitude, pos.coords.longitude, 17);
                    completarDesdeMapa(pos.coords.latitude, pos.coords.longitude);
                }, () => {
                    botonUbicacion.disabled = false; botonUbicacion.innerHTML = original;
                    mostrarAviso('No pudimos obtener tu ubicación (permiso denegado o sin senal).', 'warning');
                }, { enableHighAccuracy: true, timeout: 10000 });
            });
        }

        return {
            async refrescarMapa() {
                await asegurarMapa().catch(e => mostrarAviso(e.message, 'danger'));
                if (mapa) mapa.invalidateSize();
            },
            limpiar() {
                input.value = '';
                mostrarAviso('');
                ocultarLista();
                if (marcador && mapa) { mapa.removeLayer(marcador); marcador = null; }
                if (mapa) mapa.setView(CENTRO_INICIAL, 11);
            },
            // Al editar: escribe el texto y trata de ubicarlo en el mapa.
            async establecerTexto(texto) {
                input.value = texto || '';
                mostrarAviso('');
                const [primera, ...resto] = String(texto || '').split(',');
                const { texto: calle, numero } = separarNumero(primera);
                if (calle.length < 3) return;
                try {
                    const f = (await buscarPhoton([calle, ...resto].join(' ')))[0];
                    if (f) { const s = aSugerencia(f, numero); await ubicarEnMapa(s.lat, s.lon, 16); }
                } catch (e) { /* el mapa es solo una ayuda */ }
            }
        };
    }

    window.SelectorDireccion = { crear };
})();
