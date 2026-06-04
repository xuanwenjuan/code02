import { useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { OrbitControls, Grid, Center } from '@react-three/drei'
import * as THREE from 'three'

function DemoModel() {
  const meshRef = useRef<THREE.Mesh>(null)

  useFrame((_, delta) => {
    if (meshRef.current) {
      meshRef.current.rotation.y += delta * 0.15
    }
  })

  return (
    <Center>
      <mesh ref={meshRef} castShadow receiveShadow>
        <torusKnotGeometry args={[1, 0.35, 128, 32]} />
        <meshStandardMaterial
          color="#4488cc"
          metalness={0.6}
          roughness={0.25}
        />
      </mesh>
    </Center>
  )
}

function SceneContent() {
  return (
    <>
      <ambientLight intensity={0.5} />
      <directionalLight
        position={[5, 8, 5]}
        intensity={1.2}
        castShadow
      />
      <directionalLight position={[-3, 4, -2]} intensity={0.3} />
      <pointLight position={[0, 5, 0]} intensity={0.5} color="#00E5FF" />

      <DemoModel />

      <Grid
        args={[30, 30]}
        cellSize={0.5}
        cellThickness={0.5}
        cellColor="#1A3355"
        sectionSize={5}
        sectionThickness={1}
        sectionColor="#00E5FF"
        fadeDistance={30}
        fadeStrength={1}
        infiniteGrid
      />

      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.1}
        minDistance={2}
        maxDistance={50}
      />
    </>
  )
}

export default function Scene() {
  return (
    <Canvas
      shadows
      camera={{ position: [5, 4, 5], fov: 50 }}
      gl={{ antialias: true, alpha: false }}
      style={{ background: '#0A1628' }}
    >
      <SceneContent />
    </Canvas>
  )
}
