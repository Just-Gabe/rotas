const express = require('express');
const fetch = require('node-fetch');

// descomentar a linha abaixo no prod
const functions = require("firebase-functions"); 

const app = express();

// remover as linhas no prod
// const port = 3000;
// app.use(express.static('public'));


// não comentar no prod
const cors = require("cors");
app.use(cors({ origin: true }));

app.use(express.json());


/**
 * Calcula a distância total de um caminho (uma lista de coordenadas).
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
 * Calcula a distância em "linha reta" entre duas coordenadas geográficas.
 */
function haversineDistance(coords1, coords2) {
    function toRad(x) { return x * Math.PI / 180; }
    const lon1 = coords1.lon || coords1.lng;
    const lat1 = coords1.lat;
    const lon2 = coords2.lon || coords2.lng;
    const lat2 = coords2.lat;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

/**
 * Constrói um grafo de ruas a partir dos dados do OpenStreetMap.
 */
function buildGraph(osmData) {
    const nodes = new Map();
    const ways = osmData.elements.filter(e => e.type === 'way');
    osmData.elements.filter(e => e.type === 'node').forEach(node => {
        nodes.set(node.id, { lat: node.lat, lon: node.lon, neighbors: new Set() });
    });
    ways.forEach(way => {
        for (let i = 0; i < way.nodes.length - 1; i++) {
            const nodeA = nodes.get(way.nodes[i]), nodeB = nodes.get(way.nodes[i + 1]);
            if (nodeA && nodeB) {
                nodeA.neighbors.add(way.nodes[i + 1]);
                nodeB.neighbors.add(way.nodes[i]);
            }
        }
    });
    for (const node of nodes.values()) {
        node.neighbors = Array.from(node.neighbors);
    }
    return nodes;
}

class AStarNode {
    constructor(id, parent = null) { this.id = id; this.parent = parent; this.g = 0; this.h = 0; this.f = 0; }
}

/**
 * Executa o algoritmo A* em um grafo para encontrar o caminho mais curto.
 */
function aStarOnGraph(startId, endId, graph) {
    const openList = [], closedList = new Set(), gScores = new Map();
    const startNodeData = graph.get(startId), endNodeData = graph.get(endId);
    if (!startNodeData || !endNodeData) return null;
    const startNode = new AStarNode(startId);
    startNode.h = haversineDistance(startNodeData, endNodeData);
    startNode.f = startNode.h;
    openList.push(startNode);
    gScores.set(startId, 0);
    while (openList.length > 0) {
        openList.sort((a, b) => a.f - b.f);
        const currentNode = openList.shift();
        if (currentNode.id === endId) {
            let path = []; let temp = currentNode;
            while (temp !== null) {
                path.push(graph.get(temp.id));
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
            const tentativeGScore = currentNode.g + haversineDistance(currentGraphNode, neighborGraphNode);
            if (!gScores.has(neighborId) || tentativeGScore < gScores.get(neighborId)) {
                gScores.set(neighborId, tentativeGScore);
                const neighbor = new AStarNode(neighborId, currentNode);
                neighbor.g = tentativeGScore;
                neighbor.h = haversineDistance(neighborGraphNode, endNodeData);
                neighbor.f = neighbor.g + neighbor.h;
                if (!openList.some(n => n.id === neighborId)) openList.push(neighbor);
            }
        }
    }
    return null;
}

/**
 * Ordena as paradas intermediárias usando a heurística do "Vizinho Mais Próximo".
 * Mantém a partida como primeiro ponto e a chegada como último.
 */
function sortWaypointsByNearestNeighbor(waypoints) {
    if (waypoints.length <= 2) return waypoints; // Nada a ordenar

    const startPoint = waypoints[0];
    const endPoint = waypoints[waypoints.length - 1];
    let stopsToVisit = waypoints.slice(1, -1);

    const orderedRoute = [startPoint];
    let currentPoint = startPoint;

    while (stopsToVisit.length > 0) {
        let nearestStopIndex = -1;
        let minDistance = Infinity;

        stopsToVisit.forEach((stop, index) => {
            const distance = haversineDistance(currentPoint, stop);
            if (distance < minDistance) {
                minDistance = distance;
                nearestStopIndex = index;
            }
        });

        const nearestStop = stopsToVisit.splice(nearestStopIndex, 1)[0];
        orderedRoute.push(nearestStop);
        currentPoint = nearestStop;
    }

    orderedRoute.push(endPoint);
    console.log("Waypoints reordenados para uma rota mais eficiente.");
    return orderedRoute;
}


app.post('/find-road-path', async (req, res) => {
    try {
        const { waypoints } = req.body;
        const validWaypoints = (waypoints || []).filter(wp => wp && typeof wp.lat === 'number' && typeof wp.lng === 'number');

        if (validWaypoints.length < 2) {
            return res.status(400).json({ message: "É necessário fornecer pelo menos 2 waypoints válidos." });
        }

        const orderedWaypoints = sortWaypointsByNearestNeighbor(validWaypoints);

        let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
        orderedWaypoints.forEach(wp => {
            minLat = Math.min(minLat, wp.lat); maxLat = Math.max(maxLat, wp.lat);
            minLng = Math.min(minLng, wp.lng); maxLng = Math.max(maxLng, wp.lng);
        });
        
        const bbox = [minLat - 0.01, minLng - 0.01, maxLat + 0.01, maxLng + 0.01].join(',');
        const overpassQuery = `[out:json][timeout:60];(way(${bbox})["highway"];);(._;>;);out;`;
        const overpassUrl = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(overpassQuery)}`;
        
        console.log("Buscando dados do OSM...");
        const response = await fetch(overpassUrl, { headers: { 'User-Agent': 'AStarRoutePlanner/1.0' } });
        if (!response.ok) throw new Error(`API Overpass: ${response.status} - ${await response.text()}`);
        
        const osmData = await response.json();
        const graph = buildGraph(osmData);
        if (graph.size === 0) return res.status(400).json({ message: "Nenhuma rua encontrada na área." });

        let fullPath = [];
        // Loop agora usa a lista ORDENADA
        for (let i = 0; i < orderedWaypoints.length - 1; i++) {
            const startPoint = orderedWaypoints[i], endPoint = orderedWaypoints[i + 1];

            let startNodeId, endNodeId, minStartDist = Infinity, minEndDist = Infinity;
            for (const [id, nodeData] of graph.entries()) {
                const startDist = haversineDistance(startPoint, nodeData);
                if (startDist < minStartDist) { minStartDist = startDist; startNodeId = id; }
                const endDist = haversineDistance(endPoint, nodeData);
                if (endDist < minEndDist) { minEndDist = endDist; endNodeId = id; }
            }
            
            console.log(`Calculando segmento ${i + 1}: Nó ${startNodeId} -> Nó ${endNodeId}`);
            const segmentPath = aStarOnGraph(startNodeId, endNodeId, graph);

            if (!segmentPath) {
                return res.status(404).json({ message: `Não foi possível encontrar um caminho para o segmento ${i + 1}.` });
            }
            fullPath = fullPath.concat(i > 0 ? segmentPath.slice(1) : segmentPath);
        }
        
        const totalDistance = calculateTotalDistance(fullPath);
        console.log(`Cálculo final: Distância: ${totalDistance.toFixed(2)} km`);
        res.json({ path: fullPath, distance: totalDistance });

    } catch (error) {
        console.error("Erro no processo:", error);
        res.status(500).json({ message: "Falha ao processar a requisição.", details: error.message });
    }
});


// descomentar nos testes
// app.listen(port, () => {
//     console.log(`Servidor rodando em http://localhost:${port}`);
// });

exports.api = functions.https.onRequest(app);

