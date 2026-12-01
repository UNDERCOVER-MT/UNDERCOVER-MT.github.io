#!/usr/bin/env python3
"""Generate compact browser profiles from the four final VTR models."""

import json
import math
from pathlib import Path

import vtk
from pyproj import Transformer
from vtk.util.numpy_support import vtk_to_numpy


ROOT = Path(__file__).resolve().parent
MODEL_DIR = ROOT / "trame_app" / "data"
OUTPUT = ROOT / "data" / "finalModels1d.js"
HORIZONTAL_STEP = 2  # 2 km cells sampled every second cell = 4 km spacing
MAX_DEPTH_M = 100_000.0

MODELS = {
    "gravity": ("final_joint_gravity_it38.vtr", "Density"),
    "magnetic": ("final_magnetic_2km.vtr", "Susceptibility"),
    "seismic": ("final_joint_surface_wave_it38.vtr", "Vs"),
    "mt": ("final_joint_mt_it38.vtr", "Conductivity"),
}


def read_grid(filename):
    reader = vtk.vtkXMLRectilinearGridReader()
    reader.SetFileName(str(MODEL_DIR / filename))
    reader.Update()
    grid = reader.GetOutput()
    if not grid or not grid.GetNumberOfCells():
        raise RuntimeError(f"Could not read {filename}")
    return grid


def rounded(value, significant=7):
    return float(f"{float(value):.{significant}g}")


def main():
    grids = {name: read_grid(spec[0]) for name, spec in MODELS.items()}
    reference = grids["gravity"]
    dimensions = reference.GetDimensions()
    bounds = reference.GetBounds()

    for name, grid in grids.items():
        if grid.GetDimensions() != dimensions or grid.GetBounds() != bounds:
            raise RuntimeError(f"{name} does not share the final-model grid")

    arrays = {
        name: vtk_to_numpy(grid.GetCellData().GetArray(MODELS[name][1]))
        for name, grid in grids.items()
    }
    if any(array is None for array in arrays.values()):
        raise RuntimeError("A required final-model property array is missing")

    x = vtk_to_numpy(reference.GetXCoordinates())
    y = vtk_to_numpy(reference.GetYCoordinates())
    z = vtk_to_numpy(reference.GetZCoordinates())
    nx, ny, nz = (value - 1 for value in dimensions)
    transformer = Transformer.from_crs("EPSG:3067", "EPSG:4326", always_xy=True)

    profiles = []
    for j in range(0, ny, HORIZONTAL_STEP):
        northing = (y[j] + y[j + 1]) / 2
        for i in range(0, nx, HORIZONTAL_STEP):
            easting = (x[i] + x[i + 1]) / 2
            lon, lat = transformer.transform(easting, northing)
            samples = []

            for k in range(nz):
                if z[k] >= MAX_DEPTH_M:
                    break
                # Match the 3D viewer's exact 100 km clip. The 95–115 km
                # source cell becomes a 95–100 km cell centred at 97.5 km.
                clipped_bottom_m = min(float(z[k + 1]), MAX_DEPTH_M)
                depth_m = (float(z[k]) + clipped_bottom_m) / 2

                cell_id = i + nx * (j + ny * k)
                conductivity = float(arrays["mt"][cell_id])
                log10_resistivity = -math.log10(max(conductivity, 1e-30))
                samples.append([
                    round(float(depth_m) / 1000, 3),
                    rounded(arrays["gravity"][cell_id]),
                    rounded(arrays["magnetic"][cell_id]),
                    rounded(float(arrays["seismic"][cell_id]) / 1000),
                    rounded(log10_resistivity),
                ])

            profiles.append([round(lon, 6), round(lat, 6), samples])

    payload = {
        "source": "Final joint models, iteration 38; magnetic final 2 km model",
        "crs": "EPSG:3067",
        "horizontalSamplingKm": 4,
        "maximumDepthKm": 100,
        "columns": [
            "depth_km",
            "density_kg_m3",
            "susceptibility_si",
            "vs_km_s",
            "log10_resistivity_ohm_m",
        ],
        "profiles": profiles,
    }
    OUTPUT.write_text(
        "window.finalModels1d = "
        + json.dumps(payload, separators=(",", ":"), allow_nan=False)
        + ";\n",
        encoding="utf-8",
    )
    print(f"Wrote {len(profiles):,} profiles to {OUTPUT} ({OUTPUT.stat().st_size / 1e6:.2f} MB)")


if __name__ == "__main__":
    main()
