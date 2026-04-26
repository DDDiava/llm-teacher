"use client";

import React, { useRef, useEffect, useState, useMemo, useCallback } from "react";
import ForceGraph3D from "react-force-graph-3d";
import * as THREE from "three";
import SpriteText from "three-spritetext";
import { KnowledgeSubgraphResponse } from "@/types/graph";

type ForceGraph3DAdapterProps = {
  subgraph: KnowledgeSubgraphResponse;
  layout?: "force" | "dagre" | "radial";
  selectedNodeId?: string;
  highlightedNodeIds?: string[];
  onSelectNode: (nodeId: string) => void;
};

// Colors representing light mode palette mapping
const nodeTypeColorMap: Record<string, string> = {
  course: "#3b82f6", // blue-500
  chapter: "#06b6d4", // cyan-500
  knowledge: "#10b981", // emerald-500
  example: "#f59e0b", // amber-500
  exercise: "#ef4444", // red-500
  misconception: "#ef4444", // red-500 
  objective: "#8b5cf6", // blue-violet
};

export default function ForceGraph3DAdapter({
  subgraph,
  layout = "force",
  selectedNodeId,
  highlightedNodeIds = [],
  onSelectNode,
}: ForceGraph3DAdapterProps) {
  const fgRef = useRef<any>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState({ width: 800, height: 600 });
  const [showAllNodeLabels, setShowAllNodeLabels] = useState(false);

  // Update dimensions on resize
  useEffect(() => {
    if (!containerRef.current) return;
    const observer = new ResizeObserver((entries) => {
      for (let entry of entries) {
        setDimensions({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
        });
      }
    });
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  // Parse input data properly format for react-force-graph
  const graphData = useMemo(() => {
    if (!subgraph) return { nodes: [], links: [] };
    
    return {
      nodes: subgraph.nodes.map((n: any) => ({ ...n })),
      links: subgraph.edges.map((e: any) => ({
        ...e,
        source: e.source,
        target: e.target,
        value: 1 // default thickness / strength marker
      }))
    };
  }, [subgraph]);

  const [hoverNode, setHoverNode] = useState<any>(null);
  const [hoverLink, setHoverLink] = useState<any>(null);
  const [isEngineRunning, setIsEngineRunning] = useState(true);

  const allLabelsDistanceThreshold = useMemo(() => {
    const nodeCount = Math.max(graphData.nodes.length, 1);
    return Math.max(220, Math.min(560, 220 + Math.sqrt(nodeCount) * 18));
  }, [graphData.nodes.length]);

  const highlightNodes = useMemo(() => {
    const s = new Set<string>();
    highlightedNodeIds.forEach(n => s.add(n));
    if (selectedNodeId) s.add(selectedNodeId);
    if (hoverNode) s.add(hoverNode.id);
    return s;
  }, [highlightedNodeIds, selectedNodeId, hoverNode]);

  const highlightLinks = useMemo(() => {
    const s = new Set<any>();
    if (hoverNode) {
      graphData.links.forEach((l: any) => {
        // Handle string id or object ref properly
        const sourceId = typeof l.source === 'object' ? l.source.id : l.source;
        const targetId = typeof l.target === 'object' ? l.target.id : l.target;
        if (sourceId === hoverNode.id || targetId === hoverNode.id) {
          s.add(l);
          highlightNodes.add(sourceId);
          highlightNodes.add(targetId);
        }
      });
    }
    if (hoverLink) {
      s.add(hoverLink);
      const sourceId = typeof hoverLink.source === 'object' ? hoverLink.source.id : hoverLink.source;
      const targetId = typeof hoverLink.target === 'object' ? hoverLink.target.id : hoverLink.target;
      highlightNodes.add(sourceId);
      highlightNodes.add(targetId);
    }
    return s;
  }, [hoverNode, hoverLink, graphData.links, highlightNodes]);

  const handleNodeHover = useCallback((node: any) => {
    setHoverNode(node || null);
    if (containerRef.current) {
        containerRef.current.style.cursor = node ? 'pointer' : 'default';
    }
  }, []);

  const handleLinkHover = useCallback((link: any) => {
    setHoverLink(link || null);
  }, []);

  const updateAllLabelVisibility = useCallback(() => {
    const camera = fgRef.current?.camera?.();
    const controls = fgRef.current?.controls?.();
    if (!camera) {
      return;
    }

    const target = controls?.target instanceof THREE.Vector3 ? controls.target : new THREE.Vector3(0, 0, 0);
    const cameraDistance = camera.position.distanceTo(target);
    const shouldShowAllLabels = cameraDistance <= allLabelsDistanceThreshold;

    setShowAllNodeLabels((current) => (
      current === shouldShowAllLabels ? current : shouldShowAllLabels
    ));
  }, [allLabelsDistanceThreshold]);

  // Make 3D Object for nodes
  const createNodeObject = useCallback((node: any) => {
    const isSelected = selectedNodeId === node.id;
    const isHighlighted = highlightNodes.has(node.id);
    
    // Group contains sphere AND text sprite
    const group = new THREE.Group();

    // Node Sphere geometry
    let sphereRadius = 4;
    // slightly bigger if course or chapter
    if (node.type === "course") sphereRadius = 8;
    else if (node.type === "chapter") sphereRadius = 6;
    if (isSelected || isHighlighted) sphereRadius *= 1.2;

    const geometry = new THREE.SphereGeometry(sphereRadius, 32, 32);
    
    // Node Color
    const baseColor = nodeTypeColorMap[node.type] || "#94a3b8"; // slate-400
    
    const material = new THREE.MeshLambertMaterial({
      color: baseColor,
      transparent: true,
      opacity: (highlightNodes.size > 0 && !isHighlighted) ? 0.15 : 0.9,
      emissive: isSelected ? new THREE.Color(baseColor) : new THREE.Color(0x000000),
      emissiveIntensity: isSelected ? 0.6 : 0,
    });
    
    const sphere = new THREE.Mesh(geometry, material);
    group.add(sphere);

    // Text Label floating above the Sphere
    if (showAllNodeLabels || node.type === "course" || node.type === "chapter" || isSelected || isHighlighted || highlightNodes.size === 0) {
      const sprite = new SpriteText(node.label || "Untyped");
      sprite.color = "#334155"; // slate-700
      sprite.fontWeight = "bold";
      sprite.backgroundColor = "rgba(255, 255, 255, 0.85)";
      sprite.padding = 2;
      sprite.borderRadius = 4;
      
      // Adjust text height and size
      const textScale = showAllNodeLabels && !isSelected && !isHighlighted
        ? Math.max(sphereRadius * 1.1, 5)
        : Math.max(sphereRadius * 1.5, 8);
      sprite.textHeight = Math.min(textScale, showAllNodeLabels ? 6 : 8);
      
      // Floating offset
      sprite.position.y = sphereRadius + 2 + (sprite.textHeight / 2);
      
      // Add slight alpha depending on highlight
      if (highlightNodes.size > 0 && !isHighlighted) {
         sprite.color = showAllNodeLabels ? "#64748b" : "#94a3b8"; // slate-500 / slate-400
         sprite.backgroundColor = showAllNodeLabels ? "rgba(255, 255, 255, 0.72)" : "rgba(255, 255, 255, 0.4)";
      }
      group.add(sprite);
    }

    return group;
  }, [highlightNodes, selectedNodeId, showAllNodeLabels]);

  // Adjust camera to fit nodes on load
  useEffect(() => {
      if (fgRef.current && graphData.nodes.length > 0) {
          // Prevent explosive layout expansion by lowering charge
          fgRef.current.d3Force('charge').strength(-200); 
          
          // Increase camera rotation sensitivity
          const controls = fgRef.current.controls();
          if (controls) {
              controls.rotateSpeed = 3.0; // Responsive dragging
              controls.enableDamping = true; // Add smoothing
              controls.dampingFactor = 0.1;
              controls.addEventListener?.("change", updateAllLabelVisibility);
          }

          // Add beautiful lights into the 3D scene manually just in case
          const scene = fgRef.current.scene();
          if (scene && scene.children) {
              // Ensure we don't duplicate lights
              scene.children = scene.children.filter((c: any) => !c.isLight);

              const ambientLight = new THREE.AmbientLight(0xffffff, 1.2); 
              scene.add(ambientLight);

              const dirLight = new THREE.DirectionalLight(0xffffff, 2.0); 
              dirLight.position.set(-200, 300, 400);
              scene.add(dirLight);
          }

          setTimeout(() => {
              // Only zoom to fit nodes that aren't flying away into infinity
              const validNodesContext = (node: any) => !isNaN(node.x) && !isNaN(node.y) && !isNaN(node.z);
              fgRef.current?.zoomToFit(600, 30, validNodesContext);
              updateAllLabelVisibility();
          }, 600);

          return () => {
              controls?.removeEventListener?.("change", updateAllLabelVisibility);
          };
      }
  }, [graphData, layout, updateAllLabelVisibility]);

  // Make the graph zoom dynamically or focus on selected node
  useEffect(() => {
    if (selectedNodeId && fgRef.current && graphData.nodes.length) {
      const node = (graphData.nodes as any[]).find((n) => n.id === selectedNodeId);
      if (node) {
        let retryTimer: ReturnType<typeof setTimeout> | undefined;

        const focusNode = (attempt = 0) => {
          const x = typeof node.x === "number" && Number.isFinite(node.x) ? node.x : undefined;
          const y = typeof node.y === "number" && Number.isFinite(node.y) ? node.y : undefined;
          const z = typeof node.z === "number" && Number.isFinite(node.z) ? node.z : undefined;

          if (x === undefined || y === undefined || z === undefined) {
            if (attempt < 5) {
              retryTimer = setTimeout(() => focusNode(attempt + 1), 160);
            }
            return;
          }

          // Distance roughly scaled by node size to avoid clipping.
          const distance = 80;
          const originDistance = Math.hypot(x, y, z);
          const distRatio = originDistance > 0 ? 1 + distance / originDistance : 1;
          const nextPosition = originDistance > 0
            ? {
                x: x * distRatio,
                y: y * distRatio + 20,
                z: z * distRatio,
              }
            : {
                x,
                y: y + 20,
                z: z + distance,
              };

          if (!Number.isFinite(nextPosition.x) || !Number.isFinite(nextPosition.y) || !Number.isFinite(nextPosition.z)) {
            return;
          }

          fgRef.current.cameraPosition(
            nextPosition,
            { x, y, z },
            1000,
          );
        };

        focusNode();
        return () => {
          if (retryTimer) {
            clearTimeout(retryTimer);
          }
        };
      }
    }
  }, [selectedNodeId, graphData]);

  const resolvedDagMode = layout === "dagre" ? "td" : layout === "radial" ? "radialout" : undefined;

  return (
    <div ref={containerRef} className="w-full h-full relative bg-slate-50 overflow-hidden rounded-xl">
        {/* Loading Overlay */}
        <div 
          className={`absolute inset-0 z-50 flex items-center justify-center bg-slate-50/80 backdrop-blur-[2px] transition-opacity duration-1000 pointer-events-none
            ${isEngineRunning ? 'opacity-100' : 'opacity-0'}`}
        >
          <div className="flex flex-col items-center gap-4 p-6 bg-white shadow-xl rounded-2xl border border-slate-100">
            <div className="w-10 h-10 border-4 border-slate-200 border-t-sky-500 rounded-full animate-spin"></div>
            <div className="text-center">
              <p className="text-sm font-semibold text-slate-700 animate-pulse">正在渲染并计算 3D 知识图谱引力模型...</p>
              <p className="text-xs text-slate-400 mt-1">这可能需要几秒钟时间，为您呈现最佳的立体布局</p>
            </div>
          </div>
        </div>

        <ForceGraph3D
            ref={fgRef}
            graphData={graphData}
            backgroundColor="#f8fafc" // Match slate-50
            width={dimensions.width}
            height={dimensions.height}
            
            dagMode={resolvedDagMode as any}
            dagLevelDistance={80}
            
            // Limit physics ticks to compute layout faster and emit onEngineStop explicitly
            warmupTicks={100}
            cooldownTicks={150}
            onEngineStop={() => setIsEngineRunning(false)}
            
            // Nodes
            nodeThreeObject={createNodeObject}
            
            // Links
            linkWidth={(link: any) => highlightLinks.has(link) ? 3 : 1}
            linkColor={(link: any) => highlightLinks.has(link) ? "#94a3b8" : "#cbd5e1"}
            linkOpacity={0.6}
            
            // Directional particles representing "flow"
            linkDirectionalParticles={(link: any) => highlightLinks.has(link) ? 4 : 0}
            linkDirectionalParticleWidth={(link: any) => highlightLinks.has(link) ? 3 : 1.5}
            linkDirectionalParticleColor={() => "#64748b"} // slate-500
            linkDirectionalParticleSpeed={0.005} // Cool slow flow
            
            // Arrows on links
            linkDirectionalArrowLength={3}
            linkDirectionalArrowRelPos={1}
            
            // Events
            onNodeClick={(node: any) => onSelectNode(node.id)}
            onNodeHover={handleNodeHover}
            onLinkHover={handleLinkHover}
            
            // Interaction configs
            enableNodeDrag={true}
            // Control inertia
            d3VelocityDecay={0.3}
        />
    </div>
  );
}
