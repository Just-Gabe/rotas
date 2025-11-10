// Importa o SDK do Firebase para criar Cloud Functions
const functions = require("firebase-functions");

// Importa suas dependências de servidor existentes
const express = require("express");
const fetch = require("node-fetch");
const cors = require("cors"); // Importa o CORS que acabamos de instalar

const app = express();


app.use(cors({ origin: true }));

app.use(express.json());


/**
 * Itera sobre um caminho de coordenadas e calcula a distância total.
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
 * Calcula a distância em quilômetros entre duas coordenadas GPS.
 */
function haversineDistance(coords1, coords2) {
    function toRad(x) { return x * Math.PI / 180; }
    const lon1 = coords1.lon, lat1 = coords1.lat, lon2 = coords2.lon, lat2 = coords2.lat;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

/**
 * Constrói um grafo a partir dos dados do OpenStreetMap.
 */
function buildGraph(osmData) {
    const nodes = new Map();
    const ways = osmData.elements.filter((e) => e.type === "way");
    osmData.elements.filter((e) => e.type === "node").forEach((node) => {
        nodes.set(node.id, { lat: node.lat, lon: node.lon, neighbors: new Set() });
    });
    ways.forEach((way) => {
        for (let i = 0; i < way.nodes.length - 1; i++) {
            const nodeA = nodes.get(way.nodes[i]);
            const nodeB = nodes.get(way.nodes[i + 1]);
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
    constructor(id, parent = null) {
        this.id = id; this.parent = parent; this.g = 0; this.h = 0; this.f = 0;
    }
}

/**
 * Executa o algoritmo A* em um grafo.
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
            const path = []; let temp = currentNode;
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
                const existingIndex = openList.findIndex((node) => node.id === neighborId);
                if (existingIndex > -1) openList[existingIndex] = neighborAStarNode;
                else openList.push(neighborAStarNode);
            }
        }
    }
    return null;
}

app.post("/find-road-path", async (req, res) => {
    try {
        const { waypoints } = req.body;
        const validWaypoints = (waypoints || []).filter((wp) => wp && typeof wp.lat === "number" && typeof wp.lng === "number");
        if (validWaypoints.length < 2) {
            return res.status(400).json({ message: "É necessário fornecer pelo menos 2 waypoints válidos." });
        }
        let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
        validWaypoints.forEach((wp) => {
            minLat = Math.min(minLat, wp.lat); maxLat = Math.max(maxLat, wp.lat);
            minLng = Math.min(minLng, wp.lng); maxLng = Math.max(maxLng, wp.lng);
        });
        const bbox = [minLat - 0.01, minLng - 0.01, maxLat + 0.01, maxLng + 0.01].join(",");
        const overpassQuery = `[out:json][timeout:60];(way(${bbox})["highway"];);(._;>;);out;`;
        const overpassUrl = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(overpassQuery)}`;
        console.log("Buscando dados do OSM...");
        const response = await fetch(overpassUrl, { headers: { "User-Agent": "AStarRoutePlanner/1.0" } });
        if (!response.ok) {
            throw new Error(`A API Overpass respondeu com erro: ${response.status} - ${await response.text()}`);
        }
        const osmData = await response.json();
        console.log("Construindo o grafo...");
        const graph = buildGraph(osmData);
        if (graph.size === 0) {
            return res.status(400).json({ message: "Nenhum dado de rua encontrado na área." });
        }
        let fullPath = [];
        for (let i = 0; i < validWaypoints.length - 1; i++) {
            const startPoint = validWaypoints[i], endPoint = validWaypoints[i + 1];
            let startNodeId, endNodeId, minStartDist = Infinity, minEndDist = Infinity;
            for (const [id, nodeData] of graph.entries()) {
                const startDist = haversineDistance({ lat: startPoint.lat, lon: startPoint.lng }, nodeData);
                if (startDist < minStartDist) { minStartDist = startDist; startNodeId = id; }
                const endDist = haversineDistance({ lat: endPoint.lat, lon: endPoint.lng }, nodeData);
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


exports.api = functions.https.onRequest(app);
