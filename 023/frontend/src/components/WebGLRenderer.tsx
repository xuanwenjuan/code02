import { useEffect, useRef, useState } from 'react';
import { createShader, createProgram, createCubeData, mat4 } from '../utils/webgl';

interface WebGLRendererProps {
  vertexShaderSource: string;
  fragmentShaderSource: string;
}

export const WebGLRenderer = ({ vertexShaderSource, fragmentShaderSource }: WebGLRendererProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState<string | null>(null);
  const animationRef = useRef<number>();
  const glRef = useRef<WebGLRenderingContext | null>(null);
  const programRef = useRef<WebGLProgram | null>(null);
  const rotationRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext('webgl');
    if (!gl) {
      setError('WebGL not supported');
      return;
    }
    glRef.current = gl;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      canvas.width = rect.width * window.devicePixelRatio;
      canvas.height = rect.height * window.devicePixelRatio;
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    resize();
    window.addEventListener('resize', resize);

    const { positions, colors, indices } = createCubeData();

    const positionBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STATIC_DRAW);

    const colorBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, colorBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, colors, gl.STATIC_DRAW);

    const indexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    const render = () => {
      if (!glRef.current || !programRef.current) {
        animationRef.current = requestAnimationFrame(render);
        return;
      }

      const gl = glRef.current;
      const program = programRef.current;

      gl.clearColor(0.1, 0.1, 0.15, 1.0);
      gl.clearDepth(1.0);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      const aspect = canvas.width / canvas.height;
      const projectionMatrix = mat4.create();
      mat4.perspective(projectionMatrix, Math.PI / 4, aspect, 0.1, 100);

      const modelViewMatrix = mat4.create();
      mat4.lookAt(modelViewMatrix, [0, 0, 6], [0, 0, 0], [0, 1, 0]);

      rotationRef.current += 0.01;
      mat4.rotate(modelViewMatrix, modelViewMatrix, rotationRef.current, [0.5, 1, 0]);

      const uModelView = gl.getUniformLocation(program, 'u_modelViewMatrix');
      const uProjection = gl.getUniformLocation(program, 'u_projectionMatrix');
      gl.uniformMatrix4fv(uModelView, false, modelViewMatrix);
      gl.uniformMatrix4fv(uProjection, false, projectionMatrix);

      const aPosition = gl.getAttribLocation(program, 'a_position');
      gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
      gl.enableVertexAttribArray(aPosition);
      gl.vertexAttribPointer(aPosition, 3, gl.FLOAT, false, 0, 0);

      const aColor = gl.getAttribLocation(program, 'a_color');
      gl.bindBuffer(gl.ARRAY_BUFFER, colorBuffer);
      gl.enableVertexAttribArray(aColor);
      gl.vertexAttribPointer(aColor, 4, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
      gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);

      animationRef.current = requestAnimationFrame(render);
    };

    render();

    return () => {
      window.removeEventListener('resize', resize);
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const gl = glRef.current;
    if (!gl) return;

    setError(null);

    if (programRef.current) {
      gl.deleteProgram(programRef.current);
      programRef.current = null;
    }

    const vertexShader = createShader(gl, gl.VERTEX_SHADER, vertexShaderSource);
    const fragmentShader = createShader(gl, gl.FRAGMENT_SHADER, fragmentShaderSource);

    if (!vertexShader || !fragmentShader) {
      const compileError = gl.getShaderInfoLog(vertexShader || fragmentShader!);
      setError(`Shader compile error: ${compileError || 'Unknown error'}`);
      return;
    }

    const program = createProgram(gl, vertexShader, fragmentShader);
    if (!program) {
      const linkError = gl.getProgramInfoLog(programRef.current!);
      setError(`Program link error: ${linkError || 'Unknown error'}`);
      gl.deleteShader(vertexShader);
      gl.deleteShader(fragmentShader);
      return;
    }

    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    programRef.current = program;
    gl.useProgram(program);
  }, [vertexShaderSource, fragmentShaderSource]);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', background: '#1a1a2e' }}>
      <canvas
        ref={canvasRef}
        style={{
          width: '100%',
          height: '100%',
          display: 'block'
        }}
      />
      {error && (
        <div style={{
          position: 'absolute',
          top: 10,
          left: 10,
          right: 10,
          padding: '12px',
          background: 'rgba(220, 38, 38, 0.95)',
          color: 'white',
          borderRadius: '6px',
          fontFamily: 'monospace',
          fontSize: '12px',
          maxHeight: '200px',
          overflow: 'auto',
          zIndex: 10
        }}>
          {error}
        </div>
      )}
    </div>
  );
};
