/* ============================================================
   ingreso.js · Ingreso por DNI, progreso por DNI y registro en inform
   ------------------------------------------------------------
   Se usa en las guías de PSeInt, Modelos y Sistemas y HTML.
   Al abrir la página se pide DNI, apellido, nombre y curso (sin
   autocompletar desde localStorage). El progreso se guarda en
   claves que llevan el DNI y cada corrección se cifra y se envía
   al mismo canal ntfy que recoge el repositorio privado "inform".
   ============================================================ */
(function () {
    'use strict';

    var cfg = window.INGRESO_CFG || {};
    var SITIO = cfg.sitio || 'guia';
    var MATERIA = cfg.materia || 'Programación';
    var PREFIJO = 'progreso_' + SITIO + '_';

    window.ALUMNO = { dni: '', apellido: '', nombre: '', curso: '' };

    var TOPIC = 'py1-inform-7ae6582c6449a0fd';
    var CLAVE_PUBLICA = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAy4M/CjOEBBmnmgPc2B+yj5O55KOVGE7voIQ41DWI8OMuuQVNlWg' +
        'zUPgTxW58x7hOW/my1uiUNbNZvm3oixTZJtBw8Lxi8rMVCv9gRArhU8QELEyY1EjB9VCYxZ0UysC1375+m+J757GB3nweSvjRY5esbKzvYOLwh' +
        '7Lj+sRY6mNgygm/RkeQKhqQ2u/L+PkIVZ7J9evXDofKYP6MOayW6kM61wqFjh32pE5kjDwMkIBmX73BgTD2elxP8iIfvKhr+dqVgft93Gn9x2' +
        '1SxbF1/Ih0ObpCzzTzbMsl2MRiZKR7PndaO7Wtbt1MxbvtvrpV/nTct6bMx1Rl9amYxtsdRwIDAQAB';

    /* ---------- Claves de progreso por DNI ---------- */
    window.claveProgreso = function (tipo, id) {
        var dni = (window.ALUMNO && window.ALUMNO.dni) || '__sin_dni';
        return PREFIJO + dni + '_' + tipo + '_' + id;
    };

    /* ---------- Cifrado ---------- */
    function b64(buffer) {
        var bytes = new Uint8Array(buffer), bin = '';
        for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return btoa(bin);
    }

    function bin(texto) {
        var crudo = atob(texto), bytes = new Uint8Array(crudo.length);
        for (var i = 0; i < crudo.length; i++) bytes[i] = crudo.charCodeAt(i);
        return bytes;
    }

    function comprimir(datos) {
        if (!window.CompressionStream || !window.Response || !window.Blob) {
            return Promise.resolve({ datos: datos, z: 0 });
        }
        try {
            var flujo = new Blob([datos]).stream().pipeThrough(new CompressionStream('gzip'));
            return new Response(flujo).arrayBuffer().then(function (b) {
                return { datos: new Uint8Array(b), z: 1 };
            }).catch(function () { return { datos: datos, z: 0 }; });
        } catch (e) {
            return Promise.resolve({ datos: datos, z: 0 });
        }
    }

    function cifrar(payload) {
        if (!window.crypto || !window.crypto.subtle) {
            return Promise.reject(new Error('Este navegador no soporta cifrado (usá Chrome o Firefox por HTTPS)'));
        }
        var datos = new TextEncoder().encode(JSON.stringify(payload));
        return comprimir(datos).then(function (paquete) {
            return crypto.subtle.importKey('spki', bin(CLAVE_PUBLICA),
                { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']
            ).then(function (publica) {
                return crypto.subtle.generateKey(
                    { name: 'AES-GCM', length: 256 }, true, ['encrypt']
                ).then(function (aes) {
                    var iv = crypto.getRandomValues(new Uint8Array(12));
                    return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, aes, paquete.datos)
                        .then(function (cifrado) {
                            return crypto.subtle.exportKey('raw', aes).then(function (cruda) {
                                return crypto.subtle.encrypt({ name: 'RSA-OAEP' }, publica, cruda)
                                    .then(function (claveCifrada) {
                                        return {
                                            k: b64(claveCifrada),
                                            i: b64(iv),
                                            d: b64(cifrado),
                                            z: paquete.z
                                        };
                                    });
                            });
                        });
                });
            });
        });
    }

    var temporizador;
    function estado(texto, clase) {
        var el = document.getElementById('estado-registro');
        if (!el) return;
        el.textContent = texto;
        el.className = clase || '';
        clearTimeout(temporizador);
        temporizador = setTimeout(function () { el.textContent = ''; el.className = ''; }, 4000);
    }

    /* Cada corrección queda registrada en el repositorio inform. */
    window.registrarActividad = function (actividad, tema, detalle, respuestas, nota) {
        var a = window.ALUMNO;
        if (!a || !a.dni) return Promise.resolve(false);
        var payload = {
            examen: ('entrega-progreso-' + SITIO + '-' + actividad).slice(0, 40),
            titulo: 'Actividad · ' + (tema || actividad),
            materia: MATERIA,
            dni: a.dni,
            apellido: a.apellido,
            nombre: a.nombre,
            curso: a.curso,
            actividad: String(actividad).slice(0, 80),
            tema: String(tema || actividad).slice(0, 120),
            nota: (nota === 0 || nota) ? nota : null,
            errores: 'Sin corrección automática',
            detalle: String(detalle == null ? '' : detalle).slice(0, 20000),
            respuestas: respuestas || {},
            momento: new Date().toISOString(),
            navegador: navigator.userAgent,
            origen: location.href
        };
        return cifrar(payload).then(function (sobre) {
            return fetch('https://ntfy.sh/' + encodeURIComponent(TOPIC), {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify(sobre)
            });
        }).then(function (r) {
            if (!r.ok) throw new Error('El canal respondió ' + r.status);
            estado('✓ Registro guardado', 'ok');
            return true;
        }).catch(function (e) {
            estado('⚠ No se pudo registrar', 'fail');
            console.warn('No se pudo registrar la actividad:', e);
            return false;
        });
    };

    /* Las entregas que ya existen también llevan el DNI del alumno. */
    if (typeof window.enviarEntrega === 'function') {
        var enviarOriginal = window.enviarEntrega;
        window.enviarEntrega = function (payload) {
            var copia = Object.assign({}, payload || {});
            copia.dni = (window.ALUMNO && window.ALUMNO.dni) || '';
            if (window.ALUMNO && window.ALUMNO.dni && !copia.apellido) {
                copia.apellido = window.ALUMNO.apellido;
                copia.nombre = window.ALUMNO.nombre;
                copia.curso = window.ALUMNO.curso;
            }
            return enviarOriginal(copia);
        };
    }

    /* ---------- Progreso de los campos de respuesta ---------- */
    function campos() {
        return Array.prototype.slice.call(document.querySelectorAll(
            'textarea.respuesta, .respuesta[contenteditable], [data-respuesta][contenteditable]'
        ));
    }

    function idCampo(el, i) {
        if (el.id) return el.id;
        var articulo = el.closest('[data-id]');
        if (articulo && articulo.dataset.id) {
            return articulo.dataset.id + '-' + i;
        }
        return 'campo-' + i;
    }

    window.guardarProgreso = function () {
        if (!window.ALUMNO || !window.ALUMNO.dni) return;
        campos().forEach(function (el, i) {
            var valor = el.value !== undefined ? el.value : el.innerHTML;
            try { localStorage.setItem(window.claveProgreso('respuesta', idCampo(el, i)), valor); } catch (e) {}
        });
    };

    window.restaurarProgreso = function () {
        campos().forEach(function (el, i) {
            var guardado = null;
            try { guardado = localStorage.getItem(window.claveProgreso('respuesta', idCampo(el, i))); } catch (e) {}
            if (guardado === null) return;
            if (el.value !== undefined) el.value = guardado;
            else el.innerHTML = guardado;
        });
    };

    document.addEventListener('input', function (ev) {
        var el = ev.target;
        if (el && el.matches && el.matches('textarea.respuesta, .respuesta[contenteditable], [data-respuesta][contenteditable]')) {
            window.guardarProgreso();
        }
    });

    document.addEventListener('click', function (ev) {
        var b = ev.target && ev.target.closest && ev.target.closest('.limpiar');
        if (b) setTimeout(window.guardarProgreso, 0);
    });

    function borrarProgresoAnterior() {
        /* Las claves viejas, sin DNI, ya no se usan. */
        try {
            var i = 0;
            while (i < localStorage.length) {
                var k = localStorage.key(i);
                if (k && k.indexOf(PREFIJO) === 0 && k.indexOf(PREFIJO + '__sin_dni_') !== 0 &&
                    !/^progreso_[a-z]+_\d+_/.test(k)) {
                    localStorage.removeItem(k);
                } else {
                    i++;
                }
            }
        } catch (e) {}
    }

    /* ---------- Cartel de ingreso ---------- */
    var estilo = document.createElement('style');
    estilo.textContent =
        '#acceso-dni{position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;background:rgba(15,23,42,.74);padding:18px;}' +
        '#acceso-dni[hidden]{display:none;}' +
        '.dni-caja{background:#fff;border-radius:16px;max-width:440px;width:100%;padding:26px;box-shadow:0 18px 45px rgba(0,0,0,.25);color:#1e293b;}' +
        '.dni-caja h2{margin:0 0 8px;font-size:1.3rem;color:#0b6623;}' +
        '.dni-caja p{margin:0 0 16px;color:#64748b;font-size:.94rem;line-height:1.5;}' +
        '.dni-caja label{display:block;font-size:.85rem;font-weight:600;margin:10px 0 3px;}' +
        '.dni-caja input{width:100%;padding:11px 12px;border:1px solid #cbd5e1;border-radius:9px;font:inherit;}' +
        '.dni-caja button{margin-top:16px;background:#0b6623;color:#fff;border:0;border-radius:9px;padding:11px 18px;font:inherit;font-weight:600;cursor:pointer;}' +
        '.dni-error{color:#b91c1c;font-size:.88rem;min-height:1.2em;margin-top:8px;}' +
        '#barra-alumno{position:fixed;right:14px;bottom:14px;z-index:9000;display:flex;align-items:center;gap:10px;background:#0f172a;color:#fff;padding:9px 13px;border-radius:999px;font-size:.85rem;box-shadow:0 6px 18px rgba(0,0,0,.25);}' +
        '#barra-alumno[hidden]{display:none;}' +
        '#barra-alumno button{background:#fff;color:#0f172a;border:0;border-radius:999px;padding:5px 10px;font:inherit;cursor:pointer;}' +
        '#estado-registro{font-size:.8rem;opacity:.95;}' +
        '#estado-registro.ok{color:#86efac;}#estado-registro.fail{color:#fca5a5;}';
    document.head.appendChild(estilo);

    function crearInterfaz() {
        if (document.getElementById('acceso-dni')) return;

        var overlay = document.createElement('div');
        overlay.id = 'acceso-dni';
        overlay.innerHTML =
            '<div class="dni-caja">' +
            '<h2>Ingresá tus datos</h2>' +
            '<p>Entrá con DNI, apellido, nombre y curso cada vez que abras la página. ' +
            'Tu progreso se guarda por DNI y cada corrección se registra en el informe de la profesora.</p>' +
            '<form id="form-ingreso">' +
            '<label for="dni">DNI (sin puntos)</label>' +
            '<input id="dni" type="text" inputmode="numeric" autocomplete="off" placeholder="Ej.: 30123456" maxlength="11">' +
            '<label for="dni-apellido">Apellido</label>' +
            '<input id="dni-apellido" type="text" autocomplete="off" placeholder="Tu apellido">' +
            '<label for="dni-nombre">Nombre</label>' +
            '<input id="dni-nombre" type="text" autocomplete="off" placeholder="Tu nombre">' +
            '<label for="dni-curso">Curso</label>' +
            '<input id="dni-curso" type="text" autocomplete="off" placeholder="Ej.: 3.º B">' +
            '<div id="dni-error" class="dni-error"></div>' +
            '<button type="submit">Ingresar</button>' +
            '</form></div>';
        document.body.appendChild(overlay);

        var barra = document.createElement('div');
        barra.id = 'barra-alumno';
        barra.hidden = true;
        barra.innerHTML =
            '<span id="estado-registro"></span>' +
            '<span id="dni-badge"></span>' +
            '<button id="cambiar-datos" type="button">Cambiar alumno</button>';
        document.body.appendChild(barra);

        var camposIngreso = ['dni', 'dni-apellido', 'dni-nombre', 'dni-curso'];
        camposIngreso.forEach(function (id) {
            var el = document.getElementById(id);
            if (el) el.value = '';
        });

        var error = document.getElementById('dni-error');
        var Form = document.getElementById('form-ingreso');
        var inputDni = document.getElementById('dni');
        var inputAp = document.getElementById('dni-apellido');
        var inputNo = document.getElementById('dni-nombre');
        var inputCur = document.getElementById('dni-curso');

        function actualizarBarra() {
            var a = window.ALUMNO;
            barra.hidden = !a.dni;
            document.getElementById('dni-badge').textContent = a.dni
                ? a.apellido + ', ' + a.nombre + ' · DNI ••••' + a.dni.slice(-4)
                : '';
        }

        overlay.hidden = false;
        actualizarBarra();
        inputDni.focus();

        Form.addEventListener('submit', function (ev) {
            ev.preventDefault();
            var dni = inputDni.value.replace(/[\s.\-]/g, '');
            var apellido = inputAp.value.trim();
            var nombre = inputNo.value.trim();
            var curso = inputCur.value.trim();

            if (!/^\d{7,9}$/.test(dni)) {
                error.textContent = 'Ingresá un DNI de 7 a 9 números, sin puntos.';
                inputDni.focus();
                return;
            }
            if (!apellido || !nombre || !curso) {
                error.textContent = 'Completá apellido, nombre y curso.';
                if (!apellido) inputAp.focus();
                else if (!nombre) inputNo.focus();
                else inputCur.focus();
                return;
            }

            window.ALUMNO = { dni: dni, apellido: apellido, nombre: nombre, curso: curso };
            error.textContent = '';
            overlay.hidden = true;
            actualizarBarra();

            /* Precargar los formularios de entrega con los datos ingresados. */
            document.querySelectorAll('form[data-examen]').forEach(function (form) {
                [['nombre', nombre], ['apellido', apellido], ['curso', curso]].forEach(function (par) {
                    var campo = form.elements[par[0]];
                    if (campo && !campo.value) campo.value = par[1];
                });
            });

            window.restaurarProgreso();
            window.dispatchEvent(new CustomEvent('ingreso-listo', { detail: window.ALUMNO }));
        });

        document.getElementById('cambiar-datos').addEventListener('click', function () {
            window.ALUMNO = { dni: '', apellido: '', nombre: '', curso: '' };
            location.reload();
        });
    }

    function iniciar() {
        borrarProgresoAnterior();
        crearInterfaz();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', iniciar);
    } else {
        iniciar();
    }
})();
