-- Create enum for user roles
CREATE TYPE public.user_role AS ENUM ('student', 'teacher');

-- Create profiles table (public data)
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role user_role NOT NULL DEFAULT 'student',
  username TEXT UNIQUE NOT NULL
);

-- Create user_details table (private data)
CREATE TABLE public.user_details (
  id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  real_name TEXT
);

-- RLS for profiles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Profiles are viewable by everyone" ON public.profiles
  FOR SELECT USING (true);

-- RLS for user_details
ALTER TABLE public.user_details ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own details" ON public.user_details
  FOR SELECT USING (auth.uid() = id);

CREATE POLICY "Teachers can view all details" ON public.user_details
  FOR SELECT USING (
    (SELECT role FROM public.profiles WHERE id = auth.uid()) = 'teacher'
  );

-- Function to handle new user signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
BEGIN
  -- Insert into profiles
  INSERT INTO public.profiles (id, username, role)
  VALUES (
    new.id, 
    -- Extract username from metadata if present, otherwise extract from the fake email
    COALESCE(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)),
    COALESCE((new.raw_user_meta_data->>'role')::public.user_role, 'student')
  );
  
  -- Insert into user_details
  INSERT INTO public.user_details (id, real_name)
  VALUES (
    new.id,
    new.raw_user_meta_data->>'full_name'
  );
  
  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Trigger to automatically create a profile on signup
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();

-- Create rovs table
CREATE TABLE public.rovs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  locked_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  locked_at TIMESTAMPTZ,
  online BOOLEAN NOT NULL DEFAULT false,
  last_ping TIMESTAMPTZ
);

-- RLS for rovs
ALTER TABLE public.rovs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ROVs are viewable by everyone" ON public.rovs
  FOR SELECT USING (true);

CREATE POLICY "Authenticated users can update ROV locks" ON public.rovs
  FOR UPDATE USING (auth.role() = 'authenticated');

-- Insert a mock ROV for testing
INSERT INTO public.rovs (id, name, online) VALUES ('rov-1', 'Blue Sub (Test)', false);
