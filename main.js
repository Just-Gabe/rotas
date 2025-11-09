
class Node {
  constructor(x, y, parent = null) {
    this.x = x;
    this.y = y;
    this.parent = parent;
    this.g = 0;
    this.h = 0;
    this.f = 0;
  }
}

function aStar(start, end, grid) {
  const openList = [];
  const closedList = [];

  openList.push(start);

  while (openList.length > 0) {
    let lowestIndex = 0;
    for (let i = 0; i < openList.length; i++) {
      if (openList[i].f < openList[lowestIndex].f) {
        lowestIndex = i;
      }
    }
    const currentNode = openList[lowestIndex];

    openList.splice(lowestIndex, 1);
    closedList.push(currentNode);

    if (currentNode.x === end.x && currentNode.y === end.y) {
      let path = [];
      let temp = currentNode;
      while (temp !== null) {
        path.push({ x: temp.x, y: temp.y });
        temp = temp.parent;
      }
      return path.reverse();
    }

    const neighbors = [];
    const { x, y } = currentNode;
    if (grid[x - 1] && grid[x - 1][y] !== undefined) neighbors.push(new Node(x - 1, y));
    if (grid[x + 1] && grid[x + 1][y] !== undefined) neighbors.push(new Node(x + 1, y));
    if (grid[x][y - 1] !== undefined) neighbors.push(new Node(x, y - 1));
    if (grid[x][y + 1] !== undefined) neighbors.push(new Node(x, y + 1));


    for (const neighbor of neighbors) {
      // Ignora vizinhos que já estão na lista fechada ou são obstáculos
      if (closedList.some(node => node.x === neighbor.x && node.y === neighbor.y) || grid[neighbor.x][neighbor.y] === 1) {
        continue;
      }

      neighbor.g = currentNode.g + 1;
      neighbor.h = Math.abs(neighbor.x - end.x) + Math.abs(neighbor.y - end.y);
      neighbor.f = neighbor.g + neighbor.h;
      neighbor.parent = currentNode;

      const existingNode = openList.find(node => node.x === neighbor.x && node.y === neighbor.y);
      if (existingNode && neighbor.g >= existingNode.g) {
          // Se já existe um caminho melhor ou igual, ignora este vizinho
          continue;
      }

      // Se não existe na openList ou se este novo caminho é melhor, adiciona/atualiza
      if (existingNode) {
          // Remove o nó antigo para substituí-lo pelo novo com caminho melhor
          const index = openList.indexOf(existingNode);
          openList.splice(index, 1);
      }
      
      openList.push(neighbor);
    }
  }

  return null;
}


const grid = [
  [0, 0, 0, 0, 0],
  [0, 1, 0, 1, 0],
  [0, 0, 0, 0, 0],
  [0, 1, 1, 1, 0],
  [0, 0, 0, 0, 0]
];
console.log(grid);

const startNode = new Node(0,0);
const endNode = new Node(4,4);

const path = aStar(startNode, endNode, grid);

if (path){
  console.log("caminho encontrado: ", path);
} else {
  console.log("Caminho não encontrado", path);
}
