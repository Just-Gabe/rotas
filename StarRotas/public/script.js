document.addEventListener('DOMContentLoaded', () => {
    const statusEl = document.getElementById('status');
    const waypointsContainer = document.getElementById('waypoints-container');
    const findPathBtn = document.getElementById('find-path-btn');
    const addStopBtn = document.getElementById('add-stop-btn');
    const resetBtn = document.getElementById('reset-btn');

    const map = L.map('map').setView([-23.5505, -46.6333], 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="http://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);

    let waypoints = [null, null]; // Armazena {latlng, marker, address}
    let pathLine = null;
    let currentLocationMarker = null;

    // --- LÓGICA DE GEOLOCALIZAÇÃO ---
    function locateUser(setAsStart = false) {
        if ("geolocation" in navigator) {
            statusEl.textContent = "Obtendo sua localização...";
            navigator.geolocation.getCurrentPosition(
                (position) => {
                    const latlng = {
                        lat: position.coords.latitude,
                        lng: position.coords.longitude
                    };

                    // Mostra um marcador azul onde o usuário está
                    if (currentLocationMarker) map.removeLayer(currentLocationMarker);
                    currentLocationMarker = L.circleMarker(latlng, {
                        radius: 8,
                        color: 'blue',
                        fillColor: '#3498db',
                        fillOpacity: 0.8
                    }).addTo(map).bindPopup("Você está aqui!").openPopup();
                    
                    map.setView(latlng, 15); // Centraliza o mapa na localização

                    // Se a função foi chamada para definir o ponto de partida
                    if (setAsStart) {
                        updateWaypoint(0, latlng, "Minha Localização Atual");
                        statusEl.textContent = "Ponto de partida definido como sua localização atual.";
                    } else {
                        statusEl.textContent = "Localização encontrada. Defina seus pontos de rota.";
                    }
                },
                (error) => {
                    let errorMessage = "Ocorreu um erro ao obter a localização.";
                    switch (error.code) {
                        case error.PERMISSION_DENIED:
                            errorMessage = "Permissão para geolocalização negada."; break;
                        case error.POSITION_UNAVAILABLE:
                            errorMessage = "Informação de localização indisponível."; break;
                        case error.TIMEOUT:
                            errorMessage = "Tempo esgotado para obter localização."; break;
                    }
                    console.error(errorMessage);
                    statusEl.textContent = errorMessage;
                }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
            );
        } else {
            statusEl.textContent = "Geolocalização não é suportada por este navegador.";
        }
    }

    // --- FUNÇÕES DA INTERFACE ---
    function updateWaypointsUI() {
        waypointsContainer.innerHTML = '';
        waypoints.forEach((wp, index) => {
            let labelText = '';
            let isStart = false;
            if (index === 0) {
                labelText = 'Partida';
                isStart = true;
            } else if (index === waypoints.length - 1) {
                labelText = 'Chegada';
            } else {
                labelText = `Parada ${index}`;
            }

            const div = document.createElement('div');
            div.className = 'input-group';
            div.setAttribute('data-index', index);
            div.innerHTML = `
                <label>${labelText}</label>
                <input type="text" placeholder="Digite um endereço..." value="${wp?.address || ''}">
                <button class="search-btn">Buscar</button>
                ${isStart ? '<button class="use-location-btn" title="Usar minha localização atual">📍</button>' : ''}
            `;
            waypointsContainer.appendChild(div);
        });

        // Reatribui os event listeners para os botões
        document.querySelectorAll('.search-btn').forEach(btn => btn.addEventListener('click', handleSearchClick));
        
        const useLocationBtn = document.querySelector('.use-location-btn');
        if (useLocationBtn) {
            useLocationBtn.addEventListener('click', () => locateUser(true)); // O 'true' indica para definir como partida
        }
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
        
        marker.on('dragend', (event) => {
            waypoints[index].latlng = event.target.getLatLng();
        });

        waypoints[index] = { latlng, marker, address };
        const inputField = waypointsContainer.querySelector(`[data-index='${index}'] input`);
        if(inputField) inputField.value = address;
    }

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

        statusEl.textContent = 'Buscando rota... (Isso pode levar alguns segundos)';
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
                statusEl.innerHTML = `
                    <strong>Rota encontrada!</strong><br>
                    Distância Total: ${distanceStr} km
                `;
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
        waypoints.forEach(wp => {
            if (wp && wp.marker) map.removeLayer(wp.marker);
        });
        waypoints = [null, null];
        pathLine = null;
        updateWaypointsUI();
        statusEl.textContent = 'Aguardando pontos...';
    });
    
    updateWaypointsUI();
    locateUser(false); // Tenta localizar o usuário ao carregar a página (sem definir como partida)
});
