const express = require('express');
const fetch = require('node-fetch'); // Certifique-se de ter instalado 'node-fetch@2'
const app = express();
const port = 3000;

app.use(express.static('public'));
app.use(express.json());

/**
 * Itera sobre um caminho de coordenadas e calcula a distância total.
 * @param {Array<object>} path - Um array de coordenadas {lat, lon}.
 * @returns {number} A distância total em quilômetros.
 */
function calculateTotalDistance(path) {
    let totalDistance = 0;
    for (let i = 0; i < path.length - 1; i++) {
        const point1 = { lat: path[i].lat, lon: path[i].lon };
        const point2 = { lat: path[i + 1].lat, lon: path[i + 1].lon };
        totalDistance += haversineDistance(point1, point2);
    }
    return totalDistance;
}

/**
 * Calcula a distância em quilômetros entre duas coordenadas GPS usando a fórmula de Haversine.
 * @param {object} coords1 - Objeto com { lat, lon }.
 * @param {object} coords2 - Objeto com { lat, lon }.
 * @returns {number} A distância em quilômetros.
 */
function haversineDistance(coords1, coords2) {
    function toRad(x) {
        return x * Math.PI / 180;
    }

    const lon1 = coords1.lon;
    const lat1 = coords1.lat;
    const lon2 = coords2.lon;
    const lat2 = coords2.lat;

    const R = 6371; // Raio da Terra em km
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    
    return R * c;
}

/**
 * Constrói um grafo (lista de adjacência) a partir dos dados retornados pelo OpenStreetMap.
 * @param {object} osmData - Os dados em JSON da API Overpass.
 * @returns {Map<number, object>} Um Map onde a chave é o ID do nó e o valor é um objeto com { lat, lon, neighbors }.
 */
function buildGraph(osmData) {
    const nodes = new Map();
    const ways = osmData.elements.filter(e => e.type === 'way');

    // Mapeia todos os nós (pontos geográficos) com suas coordenadas
    osmData.elements.filter(e => e.type === 'node').forEach(node => {
        nodes.set(node.id, {
            lat: node.lat,
            lon: node.lon,
            neighbors: new Set()
        });
    });

    // Conecta os nós baseados nas ruas (ways), criando as arestas do grafo
    ways.forEach(way => {
        for (let i = 0; i < way.nodes.length - 1; i++) {
            const nodeAId = way.nodes[i];
            const nodeBId = way.nodes[i + 1];
            const nodeA = nodes.get(nodeAId);
            const nodeB = nodes.get(nodeBId);
            
            if (nodeA && nodeB) {
                nodeA.neighbors.add(nodeBId);
                nodeB.neighbors.add(nodeAId);
            }
        }
    });
    
    // Converte os vizinhos de Set para Array para facilitar a iteração
    for (const node of nodes.values()) {
        node.neighbors = Array.from(node.neighbors);
    }

    return nodes;
}

class AStarNode {
    constructor(id, parent = null) {
        this.id = id;       // ID do nó no grafo do OSM
        this.parent = parent; // Nó pai no caminho
        this.g = 0;         // Custo real do início até este nó
        this.h = 0;         // Custo heurístico (estimado) deste nó até o fim
        this.f = 0;         // Custo total (g + h)
    }
}

/**
 * Executa o algoritmo A* em um grafo para encontrar o caminho mais curto.
 * @param {number} startId - ID do nó de partida no grafo.
 * @param {number} endId - ID do nó de chegada no grafo.
 * @param {Map} graph - O grafo construído a partir dos dados do OSM.
 * @returns {Array<object>|null} Um array de coordenadas {lat, lon} representando o caminho, or null se não houver caminho.
 */
function aStarOnGraph(startId, endId, graph) {
    const openList = [];
    const closedList = new Set();
    const gScores = new Map();

    const startNodeData = graph.get(startId);
    const endNodeData = graph.get(endId);

    if (!startNodeData || !endNodeData) return null;

    const startNode = new AStarNode(startId);
    startNode.h = haversineDistance(startNodeData, endNodeData);
    startNode.f = startNode.h;

    openList.push(startNode);
    gScores.set(startId, 0);

    while (openList.length > 0) {
        // Encontra o nó com menor 'f'. Em aplicações de larga escala,
        // uma Fila de Prioridade (Priority Queue) é muito mais eficiente que sort().
        openList.sort((a, b) => a.f - b.f);
        const currentNode = openList.shift();

        if (currentNode.id === endId) {
            // Caminho encontrado, reconstrói-o
            let path = [];
            let temp = currentNode;
            while (temp !== null) {
                const nodeData = graph.get(temp.id);
                path.push({ lat: nodeData.lat, lon: nodeData.lon });
                temp = temp.parent;
            }
            return path.reverse();
        }

        closedList.add(currentNode.id);
        const currentGraphNode = graph.get(currentNode.id);
        if (!currentGraphNode) continue;

        for (const neighborId of currentGraphNode.neighbors) {
            if (closedList.has(neighborId)) continue;
            
            const neighborGraphNode = graph.get(neighborId);
            const distanceToNeighbor = haversineDistance(currentGraphNode, neighborGraphNode);
            const tentativeGScore = currentNode.g + distanceToNeighbor;

            if (!gScores.has(neighborId) || tentativeGScore < gScores.get(neighborId)) {
                gScores.set(neighborId, tentativeGScore);

                const neighborAStarNode = new AStarNode(neighborId, currentNode);
                neighborAStarNode.g = tentativeGScore;
                neighborAStarNode.h = haversineDistance(neighborGraphNode, endNodeData);
                neighborAStarNode.f = neighborAStarNode.g + neighborAStarNode.h;

                const existingIndex = openList.findIndex(node => node.id === neighborId);
                if (existingIndex > -1) openList[existingIndex] = neighborAStarNode;
                else openList.push(neighborAStarNode);
            }
        }
    }
    return null; // Caminho não encontrado
}

app.post('/find-road-path', async (req, res) => {
    try {
        const { waypoints } = req.body;

        if (!waypoints || !Array.isArray(waypoints)) {
            return res.status(400).json({ message: "A requisição deve conter um array de waypoints." });
        }
        
        // Filtra quaisquer entradas nulas ou indefinidas que o front-end possa ter enviado
        const validWaypoints = waypoints.filter(wp => wp && typeof wp.lat === 'number' && typeof wp.lng === 'number');

        if (validWaypoints.length < 2) {
            return res.status(400).json({ message: "É necessário fornecer pelo menos 2 waypoints válidos (partida e chegada)." });
        }

        let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
        validWaypoints.forEach(wp => { // Usamos 'validWaypoints' a partir de agora
            minLat = Math.min(minLat, wp.lat);
            maxLat = Math.max(maxLat, wp.lat);
            minLng = Math.min(minLng, wp.lng);
            maxLng = Math.max(maxLng, wp.lng);
        });
        
        const bbox = [minLat - 0.01, minLng - 0.01, maxLat + 0.01, maxLng + 0.01].join(',');

        const overpassQuery = `
            [out:json][timeout:60];
            (way(${bbox})["highway"];);
            (._;>;);
            out;
        `;
        const overpassUrl = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(overpassQuery)}`;
        
        console.log("Buscando dados do OSM para a área total...");
        const response = await fetch(overpassUrl, { headers: { 'User-Agent': 'AStarRoutePlanner/1.0' } });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`A API Overpass respondeu com erro: ${response.status} - ${errorText}`);
        }
        const osmData = await response.json();

        console.log("Construindo o grafo...");
        const graph = buildGraph(osmData);
        if (graph.size === 0) {
            return res.status(400).json({ message: "Nenhum dado de rua encontrado na área. Tente pontos em uma área mais urbana." });
        }

        let fullPath = [];
        // Iterar sobre os segmentos da rota (A->B, B->C, ...)
        for (let i = 0; i < validWaypoints.length - 1; i++) {
            const startPoint = validWaypoints[i];
            const endPoint = validWaypoints[i + 1];

            // Encontra os nós do grafo mais próximos para o segmento ATUAL
            let startNodeId, endNodeId;
            let minStartDist = Infinity, minEndDist = Infinity;
            for (const [id, nodeData] of graph.entries()) {
                const startDist = haversineDistance({ lat: startPoint.lat, lon: startPoint.lng }, nodeData);
                if (startDist < minStartDist) {
                    minStartDist = startDist;
                    startNodeId = id;
                }
                const endDist = haversineDistance({ lat: endPoint.lat, lon: endPoint.lng }, nodeData);
                if (endDist < minEndDist) {
                    minEndDist = endDist;
                    endNodeId = id;
                }
            }
            
            console.log(`Calculando segmento ${i + 1}: Nó ${startNodeId} -> Nó ${endNodeId}`);
            const segmentPath = aStarOnGraph(startNodeId, endNodeId, graph);

            if (!segmentPath) {
                return res.status(404).json({ message: `Não foi possível encontrar um caminho para o segmento de ${i + 1} para ${i + 2}.` });
            }
            
            // Concatena o caminho, evitando duplicar os pontos de conexão
            fullPath = fullPath.concat(i > 0 ? segmentPath.slice(1) : segmentPath);
        }
        
        const totalDistance = calculateTotalDistance(fullPath);
        console.log(`Cálculo final: Distância: ${totalDistance.toFixed(2)} km`);

        res.json({ 
            path: fullPath,
            distance: totalDistance
        });

    } catch (error) {
        console.error("Erro no processo:", error);
        res.status(500).json({ message: "Falha ao processar a requisição.", details: error.message });
    }
});


app.listen(port, () => {
    console.log(`Servidor rodando em http://localhost:${port}`);
});
