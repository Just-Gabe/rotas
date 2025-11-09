document.addEventListener('DOMContentLoaded', () => {
    const statusEl = document.getElementById('status');
    const waypointsContainer = document.getElementById('waypoints-container');
    const findPathBtn = document.getElementById('find-path-btn');
    const addStopBtn = document.getElementById('add-stop-btn');
    const resetBtn = document.getElementById('reset-btn');
    const distance = document.getElementById('distance-km');

    const map = L.map('map').setView([-23.5505, -46.6333], 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="http://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);

    let waypoints = [null, null]; // Array para armazenar {latlng, marker, address}
    let pathLine = null;

    function updateWaypointsUI() {
        waypointsContainer.innerHTML = '';
        waypoints.forEach((wp, index) => {
            let labelText = '';
            if (index === 0) labelText = 'Partida';
            else if (index === waypoints.length - 1) labelText = 'Chegada';
            else labelText = `Parada ${index}`;

            const div = document.createElement('div');
            div.className = 'input-group';
            div.setAttribute('data-index', index);
            div.innerHTML = `
                <label>${labelText}</label>
                <input type="text" placeholder="Digite um endereço ou clique no mapa..." value="${wp?.address || ''}">
                <button class="search-btn">Buscar</button>
            `;
            waypointsContainer.appendChild(div);
        });

        // Reatribui os event listeners para os novos botões
        document.querySelectorAll('.search-btn').forEach(btn => {
            btn.addEventListener('click', handleSearchClick);
        });
    }

    async function handleSearchClick(event) {
        const index = event.target.parentElement.getAttribute('data-index');
        const input = event.target.previousElementSibling;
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
        // Remove marcador antigo, se existir
        if (waypoints[index] && waypoints[index].marker) {
            map.removeLayer(waypoints[index].marker);
        }

        const marker = L.marker(latlng, { draggable: true }).addTo(map);
        const labelText = index === 0 ? 'Partida' : (index === waypoints.length - 1 ? 'Chegada' : `Parada ${index}`);
        marker.bindPopup(labelText).openPopup();
        
        // Atualiza a posição ao arrastar
        marker.on('dragend', (event) => {
            const newLatLng = event.target.getLatLng();
            waypoints[index].latlng = newLatLng;
            // Opcional: fazer reverse geocoding para atualizar o endereço no input
        });

        waypoints[index] = { latlng, marker, address };
        // Atualiza o valor no campo de input correspondente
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
                statusEl.textContent = 'Rota encontrada!';
                
                // distancia em km
                const distaceStr = data.distance.toFixed(2).replace('.', ',');
                distance.textContent = distaceStr + 'km'; 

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
        statusEl.textContent = '';
    });
    
    updateWaypointsUI();
});
