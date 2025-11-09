document.addEventListener('DOMContentLoaded', () => {
    // --- ELEMENTOS DA DOM ---
    const statusEl = document.getElementById('status');
    const waypointsContainer = document.getElementById('waypoints-container');
    const findPathBtn = document.getElementById('find-path-btn');
    const addStopBtn = document.getElementById('add-stop-btn');
    const resetBtn = document.getElementById('reset-btn');
    const controlsPanel = document.querySelector('.controls');
    const toggleControlsBtn = document.getElementById('toggle-controls-btn');

    // --- INICIALIZAÇÃO DO MAPA ---
    const map = L.map('map').setView([-23.5505, -46.6333], 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="http://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);

    // --- VARIÁVEIS DE ESTADO ---
    let waypoints = [null, null]; // Armazena {latlng, marker, address}
    let pathLine = null;
    let currentLocationMarker = null;

    // --- LÓGICA DE RESPONSIVIDADE E UI ---

    // Função para o painel recolhível
    toggleControlsBtn.addEventListener('click', () => {
        controlsPanel.classList.toggle('active');
        // CRUCIAL: Diz ao Leaflet para recalcular seu tamanho após a animação
        setTimeout(() => {
            map.invalidateSize();
        }, 300); // O tempo deve ser igual ou maior que a transição do CSS
    });

    // Garante que o painel comece expandido em telas maiores
    if (window.innerWidth > 768) {
        controlsPanel.classList.add('active');
    }
    
    // Garante que o mapa se redimensione corretamente se o usuário mudar o tamanho da janela
    window.addEventListener('resize', () => {
        map.invalidateSize();
    });


    // --- LÓGICA DE GEOLOCALIZAÇÃO ---
    function locateUser(setAsStart = false) {
        if ("geolocation" in navigator) {
            statusEl.textContent = "Obtendo sua localização...";
            navigator.geolocation.getCurrentPosition(
                (position) => {
                    const latlng = { lat: position.coords.latitude, lng: position.coords.longitude };
                    if (currentLocationMarker) map.removeLayer(currentLocationMarker);
                    currentLocationMarker = L.circleMarker(latlng, { radius: 8, color: 'blue', fillColor: '#3498db', fillOpacity: 0.8 }).addTo(map).bindPopup("Você está aqui!").openPopup();
                    map.setView(latlng, 15);
                    if (setAsStart) {
                        updateWaypoint(0, latlng, "Minha Localização Atual");
                        statusEl.textContent = "Partida definida como sua localização.";
                    } else {
                        statusEl.textContent = "Localização encontrada.";
                    }
                },
                (error) => {
                    let errorMessage = "Erro ao obter localização.";
                    if (error.code === 1) errorMessage = "Permissão de localização negada.";
                    console.error(errorMessage);
                    statusEl.textContent = errorMessage;
                }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
            );
        } else {
            statusEl.textContent = "Geolocalização não é suportada.";
        }
    }

    // --- FUNÇÕES DA INTERFACE ---
    function updateWaypointsUI() {
        waypointsContainer.innerHTML = '';
        waypoints.forEach((wp, index) => {
            let labelText = index === 0 ? 'Partida' : (index === waypoints.length - 1 ? 'Chegada' : `Parada ${index}`);
            const div = document.createElement('div');
            div.className = 'input-group';
            div.setAttribute('data-index', index);
            div.innerHTML = `
                <label>${labelText}</label>
                <input type="text" placeholder="Digite um endereço..." value="${wp?.address || ''}">
                <button class="search-btn">Buscar</button>
                ${index === 0 ? '<button class="use-location-btn" title="Usar minha localização atual">📍</button>' : ''}
            `;
            waypointsContainer.appendChild(div);
        });
        document.querySelectorAll('.search-btn').forEach(btn => btn.addEventListener('click', handleSearchClick));
        const useLocationBtn = document.querySelector('.use-location-btn');
        if (useLocationBtn) useLocationBtn.addEventListener('click', () => locateUser(true));
    }

    async function handleSearchClick(event) {
        const index = event.target.parentElement.getAttribute('data-index');
        const input = event.target.parentElement.querySelector('input');
        const address = input.value;
        if (!address) return;

        statusEl.textContent = `Buscando "${address}"...`;
        try {
            const coords = await geocodeAddress(address);
            if (coords) {
                updateWaypoint(index, coords, address);
                map.setView(coords, 15);
                statusEl.textContent = 'Endereço encontrado!';
            } else {
                statusEl.textContent = 'Endereço não encontrado.';
            }
        } catch (error) {
            statusEl.textContent = `Erro na busca: ${error.message}`;
        }
    }

    // --- FUNÇÕES DE LÓGICA DO MAPA ---
    async function geocodeAddress(address) {
        const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(address)}`;
        const response = await fetch(url);
        const data = await response.json();
        if (data && data.length > 0) {
            return { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) };
        }
        return null;
    }

    function updateWaypoint(index, latlng, address = 'Localização no mapa') {
        if (waypoints[index] && waypoints[index].marker) map.removeLayer(waypoints[index].marker);
        const marker = L.marker(latlng, { draggable: true }).addTo(map);
        const labelText = index === 0 ? 'Partida' : (index === waypoints.length - 1 ? 'Chegada' : `Parada ${index}`);
        marker.bindPopup(labelText).openPopup();
        marker.on('dragend', (event) => { waypoints[index].latlng = event.target.getLatLng(); });
        waypoints[index] = { latlng, marker, address };
        const inputField = waypointsContainer.querySelector(`[data-index='${index}'] input`);
        if(inputField) inputField.value = address;
    }

    // --- EVENT LISTENERS PRINCIPAIS ---
    addStopBtn.addEventListener('click', () => {
        waypoints.splice(waypoints.length - 1, 0, null);
        updateWaypointsUI();
    });

    findPathBtn.addEventListener('click', async () => {
        const validWaypoints = waypoints.filter(wp => wp !== null);
        if (validWaypoints.length < 2) {
            statusEl.textContent = 'Defina pelo menos a partida e a chegada.';
            return;
        }
        statusEl.textContent = 'Buscando rota...';
        if (pathLine) map.removeLayer(pathLine);
        try {
            const response = await fetch('/find-road-path', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ waypoints: validWaypoints.map(wp => wp.latlng) })
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || 'Erro do servidor');
            if (data.path && data.path.length > 0) {
                pathLine = L.polyline(data.path, { color: 'blue', weight: 5, opacity: 0.7 }).addTo(map);
                map.fitBounds(pathLine.getBounds().pad(0.1));
                const distanceStr = data.distance.toFixed(2).replace('.', ',');
                statusEl.innerHTML = `<strong>Rota encontrada!</strong><br>Distância Total: ${distanceStr} km`;
            } else {
                statusEl.textContent = 'Não foi possível encontrar uma rota.';
            }
        } catch (error) {
            console.error(error);
            statusEl.textContent = `Erro: ${error.message}`;
        }
    });
    
    resetBtn.addEventListener('click', () => {
        if(pathLine) map.removeLayer(pathLine);
        waypoints.forEach(wp => { if (wp && wp.marker) map.removeLayer(wp.marker); });
        waypoints = [null, null];
        pathLine = null;
        updateWaypointsUI();
        statusEl.textContent = 'Aguardando pontos...';
    });
    
    updateWaypointsUI();
    locateUser(false);
});
